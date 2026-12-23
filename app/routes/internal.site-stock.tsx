// Card Broker "Inventory" tab ↔ site stock. Server-to-server only (pairing secret).
// GET  ?status=&q=&kind=&cursor=&limit=  or POST {status?, q?, kind? (card|slab|sealed), slot?, after?, limit?} (no intent) → listStock()
//      Filters (Dec 22 2026): pack (pool it sits in), from (pack on sale that can draw it, or "none"), minBits, maxBits,
//      condition, language, sort (new|old|high|low|name|place); pools:true adds onSale + drawnBy per pooled copy
// POST {intent:"price", printingKey, condition, priceBits|null, buybackBits|null}
//      {intent:"pool", copyIds, packId} | {intent:"unpool", copyIds}   (pools fill from DRAFT and FOR_SALE; unpool → FOR_SALE)
//      {intent:"activate", copyIds} (DRAFT → FOR_SALE) | {intent:"draft", copyIds} (FOR_SALE → DRAFT)
//      {intent:"pack", packId, priceBits, cardsPerPack, active}
//      Restocks (pools change only when published): "pool"/"unpool" STAGE copies for the pack's next restock;
//      {intent:"sealed-products", q?} → sealed inventory, one row per product (drafts, staged, pooled per pack, sold + copy ids)
//      {intent:"sealed-history", key?, changes?, offset?, limit?, q?, activity?} → sealed adjustment history (Available/On Hand after each row)
//      {intent:"restocks"} → staged restock + odds now/after + history per pack
//      {intent:"restock-unstage", copyIds} | {intent:"restock-publish", packId, note?} (goes live now, new pool version)
//      {intent:"pack-ev", packId, targetEvPct|null, evBandPct, minTopPer100|null, languages?, eras?,
//        minValueBits?, maxValueBits?, typeCaps?, tierMix?, topTierMin?, autoDrafts?} (only sent fields change; EV/rules internal only)
//      {intent:"restock-auto-stage", copyIds | "all"} picks the pack for each Draft card (same rules as Auto-Fill, no
//        2-hour wait) and STAGES it there; {intent:"restock-publish-all", note?} publishes every staged restock now
//      {intent:"pack-reshuffle", packId, apply?} previews (apply false) or publishes (apply true) a Reshuffle: adds Drafts
//        and, only if adding can't, takes pooled cards out so EV lands in band (loop margin ≥ 10%); new pool version
//      {intent:"build-mode", on} Build Mode for pre-launch pool building: Auto-Fill/Auto-Pick fill the pack with the
//        fewest packs left first and ignore the bottom of EV bands (loop EV ceiling still applies); "restocks" returns buildMode
//      "restocks" also returns guide: what cards to list (per pack + overall, Nov 29 2026)
//      {intent:"pack-empty", packId} sends every card in that pack's pool back to Draft (published "Pool Reset" version)
//      {intent:"pool-rotate", apply?} Fresh Shuffle (Dec 7 2026): previews (apply false) or publishes a re-deal of every
//        pack's unpulled cards (+ free cards that fit) across packs, same pool sizes, one "Fresh Shuffle" version per pack
//      {intent:"pool-rotation", on?, days?, hour?} scheduled Fresh Shuffle settings (every N days at hour, Central Time);
//        "restocks" returns rotation (settings + last run)
//      {intent:"priority-sets", sets?} priority sets (Dec 10 2026): their singles skip the 2-hour hold, pool first and swap
//        in for same-tier cards when no pack has room; with sets saves the list, "restocks" returns prioritySets
//      {intent:"auto-restock-run"} runs the hourly automatic restock now (buybacks + listed Drafts for Auto-Fill packs)
//      {intent:"remove", copyIds, reason} deletes unsold Draft/Active copies (→ REMOVED, pocket freed, logged)
//      {intent:"slot", copyId, slot, pocket?} moves one copy to a chosen slot (10001+) and pocket
//      {intent:"relink", copyId, product:{game,setName,number,finish,language,name,title,tcgplayerId,image}, priceBits?, buybackBits?}
//      switches an unsold Draft/Active copy to the right TCGplayer product (same set/number/finish/language), logged
//      {intent:"stock-counts", cards:[{key, game, setName, number, finish, language, tcgplayerId?, condition?, valueBits?}]
//        (max 60)} → {counts:{[key]:{active, draft, pools, vaults, shipping, giveaway, total, room?, packs?}}} raw singles held
//        per printing, all conditions, no demo; room/packs (with condition + valueBits) = more copies pools could take
//        (Card Broker List Cards search, Trevor Dec 11 2026)
//      {intent:"boxes"} per row: pockets on record, cards still there, last position filed and empty pockets; slab rows too (Card Broker box map + claiming)
//      {intent:"unlimited-images", images:[{tcgplayerId, image}]} points Unlimited copies of those cards at Card Broker's
//        stamp-free picture (Trevor, Nov 30 2026: Unlimited listings showed the 1st Edition stamp) → {updated}
//      Prize pools (Trevor, Nov 26): Daily Spin pools (kind "spin") and the Spark Shop (kind "sparks") come back from
//      "restocks" with kind + fill; "pack-ev" also takes fillTargets [{minBits, maxBits|null, count}] for them.
//      {intent:"spin-table"} → Daily Spin prize table (results, odds, pool size, card cap per spin)
//      {intent:"spin-table-save", tier, results:[{kind:"card"|"sparks"|"xp", min?, max?, weight}]} saves one spin
import { listingGuide } from "../site/core/listing-guide.server";
import { sealedHistory } from "../site/core/sealed-history.server";
import { priorityNewHours, prioritySets, savePrioritySets } from "../site/core/priority.server";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { brokerActor, cardBrokerAuthorized } from "../site/core/internal-auth.server";
import { DeskError, boxSummary, slabBoxSummary, fixPooledCopy, listSealedProducts, listStock, moveToSlot, movePool, regradeSlabs, relinkCopy, removeCopies, savePack, setListing, setPrice, setUnlimitedImages, stockCounts } from "../site/core/stock-desk.server";
import { RestockError, autoStageDrafts, buildModeOn, emptyPool, packEnded, setBuildMode, publishAllStaged, publishRestock, reshufflePack, runAutoRestock, savePackEv, stagedRestocks, unstageRestock } from "../site/core/restock.server";
import { rotatePools, rotationSettings, saveRotationSettings } from "../site/core/rotation.server";
import { applyBrokerPrice, intakePrice, priceKey } from "../site/core/stock.server";
import { shopCatalog } from "../site/store/store.server";
import { SpinTableError, saveSiteSpinTier, siteSpinTableView } from "../site/rewards/spin-table.server";

const deny = () => Response.json({ error: "Unavailable." }, { status: 403, headers: { "Cache-Control": "no-store" } });

export async function loader({ request }: LoaderFunctionArgs) {
  if (!cardBrokerAuthorized(request)) return deny();
  const u = new URL(request.url);
  const data = await listStock(db, {
    status: u.searchParams.get("status") || undefined,
    q: u.searchParams.get("q") || undefined,
    kind: u.searchParams.get("kind") || undefined,
    cursor: u.searchParams.get("cursor") || undefined,
    limit: Number(u.searchParams.get("limit")) || undefined,
  });
  return Response.json(data, { headers: { "Cache-Control": "no-store" } });
}

/** Packs customers can buy now and the copies each draws from: the store's own (cached) catalog, so it always agrees. */
async function salePools() {
  const { packViews } = await shopCatalog(db);
  return packViews.filter((p) => !p.staffTest).map((p) => ({ id: p.id, title: p.title, cardIds: p.cardIds }));
}

/* Expired packs off the staff Pools list (Trevor, Dec 18 2026: "clear out all of the expired packs, Chase, Collector, and Bit",
   picked "Hide them from staff lists"). A pack whose Limited time is over leaves the list unless cards are staged for
   it (a restock left open with no cards in it doesn't count, Dec 23 2026). Its pool is untouched: Bit and Collector
   keep lending to (and restocking for) Pixel, Crown and Sapphire. */
async function shownRestocks() {
  const [packs, ended] = await Promise.all([
    stagedRestocks(db),
    db.sitePack.findMany({ where: { limitedUntil: { not: null } }, select: { id: true, limitedEnds: true, limitedUntil: true } }),
  ]);
  const gone = new Set(ended.filter((p) => packEnded(p)).map((p) => p.id));
  return packs.filter((p) => !gone.has(p.packId) || p.adds.length + p.removes.length > 0);
}

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST" || !cardBrokerAuthorized(request)) return deny();
  const raw = await request.text();
  if (raw.length > 64_000) return Response.json({ error: "Too large." }, { status: 413 });
  let b: Record<string, unknown>;
  try {
    b = JSON.parse(raw);
  } catch {
    return Response.json({ error: "Invalid JSON." }, { status: 422 });
  }
  const actor = brokerActor(request);
  if (b.intent === undefined || b.intent === "list") {
    const limit = Number(b.limit);
    const text = (k: string) => (typeof b[k] === "string" ? (b[k] as string) : undefined);
    const whole = (k: string) => (Number.isInteger(b[k]) ? (b[k] as number) : undefined);
    return Response.json(
      await listStock(db, {
        status: typeof b.status === "string" ? b.status : undefined,
        q: typeof b.q === "string" ? b.q : undefined,
        kind: typeof b.kind === "string" ? b.kind : undefined,
        cursor: typeof b.after === "string" ? b.after : typeof b.cursor === "string" ? b.cursor : undefined,
        limit: Number.isInteger(limit) ? Math.min(limit, 100) : 50,
        slot: Number.isInteger(b.slot) ? (b.slot as number) : undefined,
        pack: text("pack"),
        from: text("from"),
        minBits: whole("minBits"),
        maxBits: whole("maxBits"),
        condition: text("condition"),
        language: text("language"),
        sort: text("sort"),
        pools: b.pools === true,
      }, salePools),
      { headers: { "Cache-Control": "no-store" } },
    );
  }
  try {
    switch (b.intent) {
      case "price": {
        const p = await setPrice(db, actor, String(b.printingKey || ""), String(b.condition || ""), b.priceBits, b.buybackBits);
        return Response.json({ ok: true, price: { printingKey: String(b.printingKey), condition: String(b.condition), priceBits: p.retailBits, buybackBits: p.buybackBits } });
      }
      case "pool":
        return Response.json({ ok: true, ...(await movePool(db, actor, (b.copyIds as string[]) || [], String(b.packId || "") || "missing")) });
      case "unpool":
        return Response.json({ ok: true, ...(await movePool(db, actor, (b.copyIds as string[]) || [], null)) });
      case "activate":
      case "draft":
        return Response.json({ ok: true, ...(await setListing(db, actor, (b.copyIds as string[]) || [], b.intent === "activate")) });
      case "pack": {
        const p = await savePack(db, String(b.packId || ""), b.priceBits, b.cardsPerPack, b.active === true);
        return Response.json({ ok: true, pack: { id: p.id, priceBits: p.priceBits, cardsPerPack: p.cardsPerPack, active: p.active } });
      }
      // Sealed inventory, one row per product with copy ids (Trevor, Dec 9 2026).
      case "sealed-products":
        return Response.json({ ok: true, ...(await listSealedProducts(db, { q: typeof b.q === "string" ? b.q : "" })) }, { headers: { "Cache-Control": "no-store" } });
      // Sealed inventory adjustment history (Trevor, Dec 17 2026): one product (key) or all sealed, newest first.
      case "sealed-history":
        return Response.json({ ok: true, ...(await sealedHistory(db, { key: b.key, changes: b.changes, offset: b.offset, limit: b.limit, q: b.q, activity: b.activity })) }, { headers: { "Cache-Control": "no-store" } });
      case "restocks":
        return Response.json(
          { ok: true, packs: await shownRestocks(), buildMode: await buildModeOn(db), guide: await listingGuide(db), rotation: await rotationSettings(db), prioritySets: await prioritySets(db), priorityNewHours: await priorityNewHours(db) },
          { headers: { "Cache-Control": "no-store" } },
        );
      // Build Mode (Trevor, Nov 28 2026): pre-launch even fill; band bottom ignored, loop EV ceiling kept.
      case "build-mode":
        return Response.json({ ok: true, ...(await setBuildMode(db, b.on === true, actor)) });
      case "restock-unstage":
        return Response.json({ ok: true, ...(await unstageRestock(db, actor, b.copyIds)) });
      case "restock-publish": {
        const r = await publishRestock(db, actor, String(b.packId || ""), b.note, b.override);
        return Response.json({ ok: true, restock: { packId: r.packId, version: r.version, poolHash: r.poolHash, poolSize: r.poolSize, added: (r.addIds as string[]).length, removed: (r.removeIds as string[]).length } });
      }
      // Auto-pick packs (Trevor, Nov 27 2026): staff don't choose the pack; nothing is live until published.
      case "restock-auto-stage":
        return Response.json({ ok: true, ...(await autoStageDrafts(db, actor, b.copyIds === "all" ? "all" : b.copyIds)) });
      case "restock-publish-all":
        return Response.json({ ok: true, ...(await publishAllStaged(db, actor, b.note)) });
      // Reshuffle (Trevor, Nov 27 2026): bring one pack's EV into its band / buyback-loop margin; apply publishes a version.
      // Send Whole Pool Back To Drafts (Trevor, Nov 28 2026): one published "Pool Reset" version.
      case "pack-empty":
        return Response.json({ ok: true, ...(await emptyPool(db, actor, String(b.packId || ""))) });
      // Fresh Shuffle (Trevor, Dec 7 2026): re-deal pooled cards across packs so chases look fresh; same pool sizes.
      case "pool-rotate":
        return Response.json({ ok: true, ...(await rotatePools(db, actor, b.apply === true)) });
      case "pool-rotation":
        return Response.json({ ok: true, rotation: await saveRotationSettings(db, b, actor) });
      case "priority-sets":
        return Response.json({ ok: true, ...(b.sets === undefined && b.newHours === undefined ? { sets: await prioritySets(db), newHours: await priorityNewHours(db) } : await savePrioritySets(db, b, actor)) });
      case "pack-reshuffle":
        return Response.json({ ok: true, ...(await reshufflePack(db, actor, String(b.packId || ""), b.apply === true)) });
      case "pack-ev": {
        const p = await savePackEv(db, String(b.packId || ""), b);
        return Response.json({ ok: true, pack: { id: p.id, kind: p.kind, targetEvPct: p.targetEvPct, evBandPct: p.evBandPct, minTopPer100: p.minTopPer100, languages: p.languages, eras: p.eras, autoDrafts: p.autoDrafts, fillTargets: p.fillTargets } });
      }
      case "remove":
        return Response.json({ ok: true, ...(await removeCopies(db, actor, b.copyIds, b.reason)) });
      case "unlimited-images":
        return Response.json({ ok: true, ...(await setUnlimitedImages(db, b.images)) });
      case "stock-counts":
        return Response.json({ counts: await stockCounts(db, b.cards) }, { headers: { "Cache-Control": "no-store" } });
      case "boxes":
        return Response.json({ ok: true, boxes: await boxSummary(db), slabBoxes: await slabBoxSummary(db) }, { headers: { "Cache-Control": "no-store" } });
      case "slot":
        return Response.json({ ok: true, ...(await moveToSlot(db, actor, b.copyId, b.slot, b.pocket)) });
      case "relink": {
        const r = await relinkCopy(db, actor, b.copyId, b.product as Record<string, unknown> | undefined);
        const price = intakePrice(b);
        if (price) await applyBrokerPrice(db, priceKey(r.printingKey, r.condition), price);
        return Response.json({ ok: true, ...r });
      }
      // Fix or delete a pooled card (Trevor, Nov 27 2026): leaves the pool as a published correction version first.
      case "pool-fix": {
        const r = await fixPooledCopy(db, actor, {
          copyId: b.copyId,
          action: b.action,
          reason: b.reason,
          product: (b.product as Record<string, unknown> | undefined) ?? null,
          condition: b.condition,
        });
        const price = r.switched ? intakePrice(b) : null;
        if (price) await applyBrokerPrice(db, priceKey(r.printingKey, r.condition), price);
        return Response.json({ ok: true, ...r });
      }
      // {intent:"slab-regrade", items:[{grader, cert, grade, priceBits?, buybackBits?}]} corrects listed slabs' grades
      // (Pristine / Black Label, Dec 9 2026) and sets the new grade's price → {changed, skipped}
      case "slab-regrade": {
        const r = await regradeSlabs(db, actor, b.items);
        const items = Array.isArray(b.items) ? (b.items as Record<string, unknown>[]) : [];
        const seen = new Set<string>();
        for (const ch of r.changed) {
          const k = priceKey(ch.printingKey, ch.condition);
          if (seen.has(k)) continue;
          seen.add(k);
          const it = items.find((x) => String(x?.grader ?? "").toUpperCase() === ch.grader && String(x?.cert ?? "").trim() === ch.cert);
          const price = it ? intakePrice(it) : null;
          if (price) await applyBrokerPrice(db, k, price);
        }
        return Response.json({ ok: true, ...r });
      }
      case "spin-table":
        return Response.json({ ok: true, ...(await siteSpinTableView(db)) }, { headers: { "Cache-Control": "no-store" } });
      case "spin-table-save":
        return Response.json({ ok: true, ...(await saveSiteSpinTier(db, b.tier, b.results)) });
      case "auto-restock-run":
        return Response.json({ ok: true, ...(await runAutoRestock(db, { force: true })) });
      default:
        return Response.json({ error: "Unknown intent." }, { status: 422 });
    }
  } catch (e) {
    if (e instanceof DeskError || e instanceof RestockError || e instanceof SpinTableError) return Response.json({ error: e.message }, { status: 422 });
    throw e;
  }
}
