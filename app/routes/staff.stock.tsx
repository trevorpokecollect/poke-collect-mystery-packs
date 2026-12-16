// Staff stock desk for the standalone site: every SiteCopy Card Broker sent, with slot/pocket,
// plus the controls to price printings, fill pack pools and turn pack editions on.
// 404 unless CARDBIT_SITE=on and the signed-in email is in SITE_STAFF_EMAILS.
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import type { Prisma } from "@prisma/client";
import prisma from "../db.server";
import { currentStaffCandidate } from "../site/core/auth.server";
import { esc } from "../site/core/simple-page";
import { priceKey, shelfLabel } from "../site/core/stock.server";
import { DeskError, movePool, setListing, setPrice } from "../site/core/stock-desk.server";
import { RestockError, publishRestock, unstageRestock } from "../site/core/restock.server";
import { DemoError, demoSummary, giveDemoPacks, giveDemoVaultCards, grantDemoCardbits, markDemo, wipeDemo } from "../site/core/demo.server";
import { notFound, sameOrigin, staffUser } from "../site/shipping/staff.server";
import { SubscriptionError, compPasses, endCompPass, grantCompPass } from "../site/play/subscriptions.server";
import { FAVICON_TAGS } from "../site/core/favicon";

const STATUSES = ["DRAFT", "FOR_SALE", "POOLED", "VAULTED", "SHIP_LOCKED", "SHIPPED", "REMOVED", "PRIZE"];
const resolve = (r: Request) => currentStaffCandidate(prisma, r);
const loc = (slot: number | null, pocket: number | null) => {
  if (slot == null) return "Unfiled";
  return shelfLabel(slot, pocket);
};
const bitsOrNull = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").replace(/[, ]/g, "");
  if (!s) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) && n > 0 && n <= 10_000_000 ? n : NaN;
};

async function gate(request: Request) {
  if (process.env.CARDBIT_SITE !== "on") return null;
  return staffUser(request, resolve);
}

export async function action({ request }: ActionFunctionArgs) {
  const staff = await gate(request);
  if (!staff) return notFound();
  if (!sameOrigin(request)) return new Response("Forbidden", { status: 403 });
  const fd = await request.formData();
  const intent = String(fd.get("intent") || "");
  const back = String(fd.get("back") || "/staff/stock");
  let note = "";
  const actor = `staff:${staff.email}`;
  if (intent.startsWith("demo-")) {
    try {
      note = await demoAction(intent, fd, actor);
    } catch (e) {
      if (!(e instanceof DemoError)) throw e;
      note = e.message;
    }
  } else if (intent === "comp-pass" || intent === "comp-pass-end") {
    // Staff test pass: a plan's perks on one account, no charge, no Cardbits (logged as a staff action).
    try {
      if (intent === "comp-pass") {
        const r = await grantCompPass(prisma, actor, { email: fd.get("email"), tier: fd.get("tier"), days: fd.get("days"), requestId: fd.get("requestId") });
        note = r.replay ? "Already done." : `${r.email} has a ${r.tier.name} test pass until ${r.until!.toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", year: "numeric" })}.`;
      } else {
        const r = await endCompPass(prisma, actor, { email: fd.get("email") });
        note = `Test pass ended for ${r.email}.`;
      }
    } catch (e) {
      if (!(e instanceof SubscriptionError)) throw e;
      note = e.message;
    }
  } else if (intent === "price") {
    try {
      await setPrice(prisma, `staff:${staff.email}`, String(fd.get("printingKey") || ""), String(fd.get("condition") || ""), fd.get("retailBits"), fd.get("buybackBits"));
      note = "Price saved. Card Broker's next price update replaces it.";
    } catch (e) {
      if (!(e instanceof DeskError)) throw e;
      note = e.message;
    }
  } else if (intent === "pool" || intent === "unpool" || intent === "activate" || intent === "draft") {
    const ids = fd.getAll("copyId").map(String).filter(Boolean).slice(0, 500);
    try {
      const r =
        intent === "pool" || intent === "unpool"
          ? await movePool(prisma, actor, ids, intent === "pool" ? String(fd.get("packId") || "") || "missing" : null)
          : await setListing(prisma, actor, ids, intent === "activate");
      const verb = intent === "pool" ? "staged for the next restock" : intent === "unpool" ? "staged to come out at the next restock" : "moved";
      note = `${r.moved} card${r.moved === 1 ? "" : "s"} ${verb}${r.skipped ? ` (${r.skipped} skipped: not in the right status or already staged)` : ""}.${intent === "pool" || intent === "unpool" ? " Publish the restock to change the pool." : ""}`;
    } catch (e) {
      if (!(e instanceof DeskError)) throw e;
      note = e.message;
    }
  } else if (intent === "restock-publish" || intent === "restock-unstage") {
    try {
      if (intent === "restock-publish") {
        const v = await publishRestock(prisma, actor, String(fd.get("packId") || ""), fd.get("note"), fd.get("override"));
        note = `Restock published: ${v.packId} pool version ${v.version}, ${v.poolSize} cards.`;
      } else {
        const u = await unstageRestock(prisma, actor, fd.getAll("copyId").map(String));
        note = `${u.unstaged} card${u.unstaged === 1 ? "" : "s"} unstaged.`;
      }
    } catch (e) {
      if (!(e instanceof RestockError)) throw e;
      note = e.message;
    }
  } else if (intent === "pack") {
    const id = String(fd.get("packId") || "");
    const priceBits = bitsOrNull(fd.get("priceBits"));
    const cardsPerPack = Number(fd.get("cardsPerPack"));
    if (!priceBits || Number.isNaN(priceBits) || !Number.isInteger(cardsPerPack) || cardsPerPack < 1 || cardsPerPack > 20) note = "Check the pack price and cards per pack.";
    else {
      const n = await prisma.sitePack.updateMany({ where: { id, kind: "pack" }, data: { priceBits, cardsPerPack, active: fd.get("active") === "on" } });
      note = n.count ? "Pack saved." : "Prize pools aren't sold, so they have no price.";
    }
  }
  const u = new URL(back, "http://x");
  u.searchParams.set("note", note);
  return new Response(null, { status: 303, headers: { Location: u.pathname + u.search } });
}

async function demoAction(intent: string, fd: FormData, actor: string) {
  const email = String(fd.get("email") || "");
  const plural = (n: number, w: string) => `${n.toLocaleString("en-US")} ${w}${n === 1 ? "" : "s"}`;
  // Giving free Cardbits, packs or cards is off unless SITE_DEMO_TOOLS=on (launch hardening, Nov 25).
  if (["demo-credit", "demo-packs", "demo-vault"].includes(intent) && process.env.SITE_DEMO_TOOLS !== "on")
    throw new DemoError("Demo tools are off. Set SITE_DEMO_TOOLS=on in Railway to use them.");
  switch (intent) {
    case "demo-mark":
    case "demo-unmark": {
      const r = await markDemo(prisma, actor, fd.getAll("copyId").map(String), intent === "demo-mark");
      return `${plural(r.changed, "card")} ${intent === "demo-mark" ? "marked demo" : "no longer demo"}.`;
    }
    case "demo-credit": {
      const r = await grantDemoCardbits(prisma, actor, email, fd.get("bits"), String(fd.get("requestId") || ""));
      return r.replay ? "Already credited." : `Credited ${r.bits.toLocaleString("en-US")} demo Cardbits to ${r.email}. Balance ${r.balance.toLocaleString("en-US")}.`;
    }
    case "demo-packs": {
      const r = await giveDemoPacks(prisma, actor, email, String(fd.get("packId") || ""), fd.get("count"));
      return `Gave ${r.email} ${plural(r.openings.length, "unopened " + r.pack)}.`;
    }
    case "demo-vault": {
      const r = await giveDemoVaultCards(prisma, actor, email, fd.get("count"));
      return `Put ${plural(r.copies.length, "demo card")} in ${r.email}'s vault.`;
    }
    case "demo-wipe": {
      if (String(fd.get("confirm") || "").trim().toUpperCase() !== "WIPE") return "Type WIPE to confirm.";
      const r = await wipeDemo(prisma, actor);
      return `Demo wiped: ${plural(r.copies, "card")}, ${plural(r.openings, "pack opening")}, ${plural(r.shipments, "shipment")}, ${r.bitsRemoved.toLocaleString("en-US")} Cardbits removed.`;
    }
  }
  return "Unknown demo action.";
}

export async function loader({ request }: LoaderFunctionArgs) {
  if (process.env.CARDBIT_SITE !== "on") return notFound();
  // Signed out → sign in first (signed-in non-staff still get a plain 404).
  if (!(await resolve(request))) {
    const u = new URL(request.url);
    return new Response(null, { status: 303, headers: { Location: `/sign-in?return_to=${encodeURIComponent(u.pathname + u.search)}` } });
  }
  const staff = await gate(request);
  if (!staff) return notFound();
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") || "").trim().slice(0, 100);
  const status = STATUSES.includes(url.searchParams.get("status") || "") ? url.searchParams.get("status")! : "";
  const note = (url.searchParams.get("note") || "").slice(0, 200);
  const where: Prisma.SiteCopyWhereInput = {
    ...(status ? { status } : {}),
    ...(q ? { OR: [{ title: { contains: q, mode: "insensitive" } }, { setName: { contains: q, mode: "insensitive" } }, { number: { contains: q } }] } : {}),
  };
  const [rows, counts, total, packs, poolCounts, demo, comps] = await Promise.all([
    prisma.siteCopy.findMany({ where, orderBy: { createdAt: "desc" }, take: 300 }),
    prisma.siteCopy.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.siteCopy.count({ where }),
    prisma.sitePack.findMany({ orderBy: { sortOrder: "asc" } }),
    prisma.siteCopy.groupBy({ by: ["packId"], where: { status: "POOLED" }, _count: { _all: true } }),
    demoSummary(prisma),
    compPasses(prisma),
  ]);
  const stagedRows = await prisma.siteRestock.findMany({ where: { status: "STAGED" }, select: { id: true, packId: true } });
  const stagedCounts = stagedRows.length
    ? await prisma.siteCopy.groupBy({ by: ["restockId", "status"], where: { restockId: { in: stagedRows.map((r) => r.id) } }, _count: { _all: true } })
    : [];
  const staged = (packId: string, st: string) => {
    const r = stagedRows.find((x) => x.packId === packId);
    return r ? stagedCounts.find((c) => c.restockId === r.id && c.status === st)?._count._all ?? 0 : 0;
  };
  const prices = new Map(
    (await prisma.sitePrice.findMany({ where: { printingKey: { in: [...new Set(rows.map((r) => priceKey(r.printingKey, r.condition)))] } } })).map((p) => [p.printingKey, p]),
  );
  const count = (s: string) => counts.find((c) => c.status === s)?._count._all ?? 0;
  const back = esc(url.pathname + url.search.replace(/([?&])note=[^&]*&?/, "$1"));
  const chips = ["", ...STATUSES]
    .map((s) => `<a class="chip${s === status ? " on" : ""}" href="?status=${s}${q ? `&q=${encodeURIComponent(q)}` : ""}">${s ? `${s.replace("_", " ")} (${count(s)})` : "All"}</a>`)
    .join("");
  const packRows = packs
    .map((p) => {
      const n = poolCounts.find((c) => c.packId === p.id)?._count._all ?? 0;
      return `<form method="post" class="pk"><input type="hidden" name="intent" value="pack"><input type="hidden" name="packId" value="${esc(p.id)}"><input type="hidden" name="back" value="${back}">
<b>${esc(p.title)}</b><span class="m">${n} in pool · ${Math.floor(n / p.cardsPerPack)} packs</span>
<label>Price <input name="priceBits" value="${p.priceBits}" inputmode="numeric" size="6"></label>
<label>Cards <input name="cardsPerPack" value="${p.cardsPerPack}" inputmode="numeric" size="2"></label>
<label><input type="checkbox" name="active"${p.active ? " checked" : ""}> On sale</label><button>Save</button></form>
<form method="post" class="pk"><input type="hidden" name="intent" value="restock-publish"><input type="hidden" name="packId" value="${esc(p.id)}"><input type="hidden" name="back" value="${back}">
<span class="m">Next restock: +${staged(p.id, "DRAFT")} / −${staged(p.id, "POOLED")}</span><input name="note" placeholder="Note (optional, public)" aria-label="Restock note" size="22" maxlength="200"><button${staged(p.id, "DRAFT") + staged(p.id, "POOLED") ? "" : " disabled"}>Publish Restock</button></form>`;
    })
    .join("");
  const packOpts = packs.map((p) => `<option value="${esc(p.id)}">${esc(p.title)}</option>`).join("");
  const requestId = crypto.randomUUID();
  const hid = `<input type="hidden" name="back" value="${back}">`;
  const emailIn = `<input name="email" type="email" value="trevor@poke-collect.com" aria-label="Customer email" size="24" required>`;
  const demoCounts = Object.entries(demo.byStatus).map(([s, n]) => `${n} ${s.replace("_", " ").toLowerCase()}`).join(", ");
  const demoPanel = `<section class="dm" aria-labelledby="demo-h"><h2 id="demo-h">Demo</h2>
<p class="m">For testing before launch. Demo cards come in through Card Broker like real stock; mark them here, then give them out free. Customers never see the Demo label. Demo packs and vault cards are only drawn from cards marked demo.</p>
<p class="m"><b>${demo.copies.toLocaleString("en-US")}</b> demo card${demo.copies === 1 ? "" : "s"}${demoCounts ? ` (${esc(demoCounts)})` : ""} · ${demo.openings} demo pack${demo.openings === 1 ? "" : "s"} given · ${demo.creditedBits.toLocaleString("en-US")} demo Cardbits credited</p>
<form method="post"><input type="hidden" name="intent" value="demo-credit"><input type="hidden" name="requestId" value="${requestId}">${hid}${emailIn}
<label>Cardbits <input name="bits" value="50000" inputmode="numeric" size="8"></label><button>Credit Demo Cardbits</button></form>
<form method="post"><input type="hidden" name="intent" value="demo-packs">${hid}${emailIn}
<select name="packId" aria-label="Pack">${packOpts}</select><label>Packs <input name="count" value="3" inputmode="numeric" size="3"></label><button>Give Unopened Packs</button></form>
<form method="post"><input type="hidden" name="intent" value="demo-vault">${hid}${emailIn}
<label>Cards <input name="count" value="10" inputmode="numeric" size="3"></label><button>Put Demo Cards in Vault</button></form>
<form method="post"><input type="hidden" name="intent" value="demo-wipe">${hid}
<label>Type WIPE <input name="confirm" autocomplete="off" size="6" aria-label="Type WIPE to confirm"></label><button class="danger">Wipe Demo</button>
<span class="m">Deletes every demo card, demo pack and shipment line, and takes back Cardbits that came from demo credits or demo buybacks.</span></form>
<h3>Pack Pass Test Pass</h3>
<p class="m">Turns on a plan's perks for one account so staff can test them. No charge, no payment, no monthly Cardbits, never counted as revenue. Works while plans are still closed.${comps.length ? ` Running now: ${comps.map((c) => `${esc(c.email)} (${esc(c.tier)}, until ${esc(c.until.toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric" }))})`).join(", ")}.` : " None running."}</p>
<form method="post"><input type="hidden" name="intent" value="comp-pass"><input type="hidden" name="requestId" value="${crypto.randomUUID()}">${hid}${emailIn}
<select name="tier" aria-label="Plan"><option value="ultimate">Ultimate</option><option value="pro">Pro</option><option value="plus">Plus</option></select>
<label>Days <input name="days" value="30" inputmode="numeric" size="3"></label><button>Give Test Pass</button></form>
<form method="post"><input type="hidden" name="intent" value="comp-pass-end">${hid}${emailIn}<button class="alt">End Test Pass</button></form></section>`;
  const body = rows.length
    ? rows
        .map((r) => {
          const p = prices.get(priceKey(r.printingKey, r.condition));
          return `<tr><td><input type="checkbox" name="copyId" value="${esc(r.id)}" form="bulk" aria-label="Select ${esc(r.title)}"></td>
<td>${r.image ? `<img src="${esc(r.image)}" alt="" width="40" loading="lazy">` : ""}</td>
<td><b>${esc(r.title)}</b><br><span class="m">${esc([r.setName, r.number, r.finish, r.language, r.condition].filter(Boolean).join(" · "))}</span></td>
<td>${esc(loc(r.slot, r.pocket))}</td><td>${esc(r.status)}${r.demo ? ` <span class="demo">Demo</span>` : ""}${r.packId ? `<br><span class="m">${esc(r.packId)}</span>` : ""}${r.restockId ? `<br><span class="m">Staged for restock</span>` : ""}</td>
<td><form method="post" class="pr"><input type="hidden" name="intent" value="price"><input type="hidden" name="printingKey" value="${esc(r.printingKey)}"><input type="hidden" name="condition" value="${esc(r.condition)}"><input type="hidden" name="back" value="${back}">
<input name="retailBits" value="${p?.retailBits ?? ""}" placeholder="Price" inputmode="numeric" size="6" aria-label="Price in Cardbits">
<input name="buybackBits" value="${p?.buybackBits ?? ""}" placeholder="Buyback" inputmode="numeric" size="6" aria-label="Buyback in Cardbits"><button>Save</button></form></td>
<td class="m">${r.createdAt.toISOString().slice(0, 16).replace("T", " ")} UTC</td></tr>`;
        })
        .join("")
    : `<tr><td colspan="7" class="m">No cards yet. Receive cards in Card Broker with “Receive to cardbit.com”.</td></tr>`;
  const page = `<!doctype html><html lang="en"><head><meta charset="utf-8">${FAVICON_TAGS}<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Stock · Cardbit Staff</title><meta name="robots" content="noindex">
<style>body{margin:0;background:#101619;color:#f6faf9;font:15px/1.45 system-ui,sans-serif}main{max-width:1280px;margin:0 auto;padding:16px}
h1{font:800 1.6rem Outfit,system-ui,sans-serif;margin:8px 0}h2{font:800 1.15rem Outfit,system-ui,sans-serif;margin:20px 0 8px}a{color:#FFB65C}.m{color:#aab4b8;font-size:.85rem}
input,select{padding:8px;border-radius:8px;border:1px solid #33424a;background:#18242a;color:inherit;font:inherit}
button{padding:8px 14px;border:0;border-radius:8px;background:#4057F5;color:#fff;font-weight:700;cursor:pointer}
.search{display:flex;gap:8px;margin:12px 0}.search input{flex:1}.note{background:#1d2b22;border-left:4px solid #FFB65C;padding:8px 12px;border-radius:6px}
.pk{display:flex;flex-wrap:wrap;gap:10px;align-items:center;padding:8px 0;border-bottom:1px solid #26343b}.pk b{min-width:140px}
.pr{display:flex;gap:6px;flex-wrap:wrap}.bulk{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:8px 0}
.demo{display:inline-block;padding:1px 8px;border-radius:999px;background:#FFB65C;color:#17213B;font-size:.75rem;font-weight:800}button.alt{background:#33424a}button.danger{background:#b3261e}
.dm{border:1px dashed #FFB65C;border-radius:12px;padding:4px 14px 12px;margin:20px 0}.dm form{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:8px 0}
.chip{display:inline-block;margin:0 6px 6px 0;padding:6px 10px;border-radius:999px;background:#18242a;text-decoration:none;color:inherit;font-size:.85rem}.chip.on{background:#4057F5}
.wrap{overflow-x:auto}table{width:100%;border-collapse:collapse}td,th{padding:8px;border-bottom:1px solid #26343b;text-align:left;vertical-align:top}th{font-size:.8rem;color:#aab4b8}</style></head>
<body><main><p class="m">Signed in as ${esc(staff.email)} · <a href="/staff/shipping">Shipping desk</a></p><h1>Site Stock</h1>
${note ? `<p class="note" role="status">${esc(note)}</p>` : ""}
<h2>Packs</h2><p class="m">Prices in Cardbits (100 = $1). A pack can only be bought while it's on sale and its pool has enough cards.</p>${packRows}
${demoPanel}
<h2>Cards</h2><form class="search"><input name="q" value="${esc(q)}" placeholder="Search name, set or number" aria-label="Search"><input type="hidden" name="status" value="${esc(status)}"><button>Search</button></form>
<div>${chips}</div><p class="m">${total.toLocaleString("en-US")} card${total === 1 ? "" : "s"}${total > rows.length ? `, newest ${rows.length} shown` : ""}. Singles show in the shop once their printing has a price. Card Broker sets prices per printing and condition; a price saved here lasts until its next update.</p>
<form method="post" id="bulk" class="bulk"><input type="hidden" name="back" value="${back}">
<select name="packId" aria-label="Pack">${packOpts}</select><button name="intent" value="pool">Stage Selected for Restock</button>
<button name="intent" value="unpool">Stage Selected to Leave Pool</button><button name="intent" value="restock-unstage" class="alt">Unstage Selected</button>
<button name="intent" value="activate">Make Selected Active</button><button name="intent" value="draft" class="alt">Move Selected to Drafts</button>
<button name="intent" value="demo-mark" class="alt">Mark Selected Demo</button><button name="intent" value="demo-unmark" class="alt">Unmark Demo</button></form>
<div class="wrap"><table><thead><tr><th></th><th></th><th>Card</th><th>Location</th><th>Status</th><th>Price / Buyback (Cardbits)</th><th>Received</th></tr></thead><tbody>${body}</tbody></table></div></main></body></html>`;
  return new Response(page, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Frame-Options": "DENY" } });
}
