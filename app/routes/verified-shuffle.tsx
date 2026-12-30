// Verified Shuffle (standalone site): explains the draw, shows the customer's seed fingerprint, lets
// them set a client seed or reveal + rotate the server seed, and re-checks past openings in the
// browser. 404 unless CARDBIT_SITE=on. Draw rules: app/site/play/fair.server.ts.
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { currentCustomer } from "../site/core/auth.server";
import { esc, htmlResponse, simplePage } from "../site/core/simple-page";
import { withFridayCopy } from "../site/core/friday";
import { withMadnessCopy } from "../site/core/madness";
import { SHUFFLE_HOW } from "../site/play/shuffle-copy";
import { FairInputError, fairView, packProof, rotateSeed, setClientSeed } from "../site/play/fair.server";

const on = () => process.env.CARDBIT_SITE === "on";
const PATH = "/verified-shuffle";

function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    const host = new URL(origin).host;
    return host === new URL(request.url).host || host === request.headers.get("x-forwarded-host");
  } catch {
    return false;
  }
}


function verifierScript() {
  // Browser re-check with Web Crypto. Mirrors fairIndex()/fairDraw() in fair.server.ts.
  return `<script>
(function(){
  var enc=new TextEncoder();
  function hex(b){return Array.from(new Uint8Array(b)).map(function(x){return x.toString(16).padStart(2,'0')}).join('')}
  async function sha(s){return hex(await crypto.subtle.digest('SHA-256',enc.encode(s)))}
  async function hmac(k,m){var key=await crypto.subtle.importKey('raw',enc.encode(k),{name:'HMAC',hash:'SHA-256'},false,['sign']);return hex(await crypto.subtle.sign('HMAC',key,enc.encode(m)))}
  document.addEventListener('click',async function(e){
    var hc=e.target.closest('[data-hash-check]');
    if(hc){
      // Pack proof: fetch the published card list and recompute its SHA-256 here. Mirrors poolVersion() in restock.server.ts.
      var d0=JSON.parse(hc.getAttribute('data-hash-check')),o0=hc.parentNode.querySelector('.vr');
      try{
        var v0=await (await fetch('/api/pool-version?pack='+encodeURIComponent(d0.packId)+'&v='+d0.version)).json();
        var ids0=(v0.poolIds||[]).slice().sort();
        var h0=await sha(ids0.join(String.fromCharCode(10)));
        if(h0!==d0.poolHash||v0.poolHash!==d0.poolHash){o0.textContent='✗ The card list does not match the published hash.';o0.className='vr err';return}
        o0.textContent='✓ Verified: all '+ids0.length.toLocaleString('en-US')+' card IDs in version '+d0.version+' hash to the fingerprint above.';o0.className='vr note';
      }catch(x){o0.textContent='Your browser could not run the check.';o0.className='vr err'}
      return;
    }
    var b=e.target.closest('[data-verify]');if(!b)return;
    var d=JSON.parse(b.getAttribute('data-verify')),out=b.parentNode.querySelector('.vr');
    try{
      if(await sha(d.serverSeed)!==d.serverSeedHash){out.textContent='✗ Seed does not match its fingerprint.';out.className='vr err';return}
      var picks=[];
      if(d.drawRule===2||d.drawRule===3||d.drawRule===4){
        // Rule 2 (different cards per pack): number every possible pack, pick number R. Mirrors distinctDraw().
        // Rule 3 adds a most-per-pack limit on the printing groups in drawCap; only packs within it are numbered.
        // Rule 4 adds a least total value (drawFloor): a pack under it is picked again with ":r1", ":r2" … after the nonce.
        if(!Array.isArray(d.poolGroups)||d.poolGroups.length!==d.poolIds.length){out.textContent='✗ Card groups are missing.';out.className='vr err';return}
        var lists=[],gl=[],at=new Map();
        d.poolGroups.forEach(function(g,i){if(!at.has(g)){at.set(g,lists.length);lists.push([]);gl.push(g)}lists[at.get(g)].push(i)});
        var k=d.pickIds.length,cap=d.drawRule>=3&&d.drawCap?d.drawCap:null,mx=cap?cap.max:k;
        var capG=new Set(cap?cap.groups:[]),cf=gl.map(function(g){return capG.has(g)?1:0});
        var suf=new Array(lists.length+1);
        suf[lists.length]=Array.from({length:k+1},function(_,r){return new Array(mx+1).fill(r===0?1n:0n)});
        for(var j=lists.length-1;j>=0;j--){(function(j){var w=BigInt(lists[j].length),f=cf[j],nx=suf[j+1];suf[j]=nx.map(function(row,r){return row.map(function(v,a){return r===0||a<f?v:v+w*nx[r-1][a-f]})})})(j)}
        var total=suf[0][k][mx];if(total===0n){out.textContent='✗ No possible pack.';out.className='vr err';return}
        var fl=d.drawRule===4?d.drawFloor:null;
        if(d.drawRule===4&&(!fl||!Array.isArray(fl.values)||fl.values.length!==d.poolIds.length)){out.textContent='✗ Box values are missing.';out.className='vr err';return}
        for(var n=0;;n++){
          var R=BigInt('0x'+await hmac(d.serverSeed,d.clientSeed+':'+d.nonce+(n?':r'+n:'')))%total,r=k,a=mx,sum=0;picks=[];
          for(var j=0;j<lists.length&&r>0;j++){var f=cf[j];if(a<f)continue;var w=BigInt(lists[j].length),rest=suf[j+1][r-1][a-f];
            if(R<w*rest){var at1=lists[j][Number(R/rest)];picks.push(d.poolIds[at1]);if(fl)sum+=fl.values[at1];R%=rest;r--;a-=f}else R-=w*rest}
          if(!fl||sum>=fl.min)break;
          if(n>=fl.redraws){out.textContent='✗ This box is under its minimum.';out.className='vr err';return}
        }
        if(fl&&n!==fl.redraws){out.textContent='✗ The number of redraws does not match.';out.className='vr err';return}
        var seen=new Set(picks.map(function(id){return d.poolGroups[d.poolIds.indexOf(id)]}));
        if(seen.size!==picks.length){out.textContent='✗ This pack repeats a card.';out.className='vr err';return}
        if(cap&&picks.filter(function(id){return capG.has(d.poolGroups[d.poolIds.indexOf(id)])}).length>cap.max){out.textContent='✗ This pack is over its limit.';out.className='vr err';return}
      }else{
        var left=d.poolIds.slice();
        for(var i=0;i<d.pickIds.length;i++){var h=await hmac(d.serverSeed,d.clientSeed+':'+d.nonce+':'+i);picks.push(left.splice(parseInt(h.slice(0,13),16)%left.length,1)[0])}
      }
      var ok=picks.join()===d.pickIds.join();
      if(!ok){out.textContent='✗ Picks do not match.';out.className='vr err';return}
      var extra='';
      if(d.poolVersions&&d.poolVersions.length){
        // Shared-pool pack (Dec 14 2026): the pool is the union of several packs' published versions.
        var inAny=new Set();
        for(var k=0;k<d.poolVersions.length;k++){
          var pv=d.poolVersions[k];
          var w=await (await fetch('/api/pool-version?pack='+encodeURIComponent(pv.packId)+'&v='+pv.version)).json();
          var wids=(w.poolIds||[]).slice().sort();
          if(await sha(wids.join(String.fromCharCode(10)))!==w.poolHash){out.textContent='✗ Pool version '+pv.version+' of '+pv.packId+' does not match its hash.';out.className='vr err';return}
          wids.forEach(function(id){inAny.add(id)});
        }
        if(!d.poolIds.every(function(id){return inAny.has(id)})){out.textContent='✗ This pool has cards that are not in its published versions.';out.className='vr err';return}
        extra=' The pool came from '+d.poolVersions.length+' published pool versions.';
      }else if(d.poolVersion&&d.packId){
        var v=await (await fetch('/api/pool-version?pack='+encodeURIComponent(d.packId)+'&v='+d.poolVersion)).json();
        var ids=(v.poolIds||[]).slice().sort();
        if(await sha(ids.join(String.fromCharCode(10)))!==v.poolHash){out.textContent='✗ Pool version '+d.poolVersion+' does not match its hash.';out.className='vr err';return}
        var inVersion=new Set(ids);
        if(!d.poolIds.every(function(id){return inVersion.has(id)})){out.textContent='✗ This pool has cards that are not in version '+d.poolVersion+'.';out.className='vr err';return}
        extra=' The pool came from published version '+d.poolVersion+'.';
      }
      out.textContent='✓ Verified: the seeds pick exactly these cards.'+extra;out.className='vr note';
    }catch(x){out.textContent='Your browser could not run the check.';out.className='vr err'}
  });
})();
</script>`;
}

type Proof = NonNullable<Awaited<ReturnType<typeof packProof>>>;

/** "Proof for <pack>" block, shown when the page is opened from a pack page's Provably Fair badge. */
function proofBlock(p: Proof) {
  const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", year: "numeric" }) : "");
  const rule =
    p.cardsPerPack > 1
      ? `Each ${esc(p.title)} holds ${p.cardsPerPack} different cards. Every possible pack of different cards is equally likely, and the draw is fixed by your seeds before you open.`
      : `Each ${esc(p.title)} holds one card, picked from the cards left in the pool by your seeds. The draw is fixed before you open.`;
  const version = p.latest
    ? `<div class="sum"><span>Current Pool Version</span><b>${p.latest.version}</b></div>
       <div class="sum"><span>Published</span><b>${esc(day(p.latest.at))}</b></div>
       <div class="sum"><span>Cards in That Version</span><b>${p.latest.poolSize.toLocaleString("en-US")}</b></div>
       <p class="fine">Pool Fingerprint (SHA-256 of Every Card ID)</p><p class="mono">${esc(p.latest.poolHash)}</p>
       <div class="row wrap"><a class="mini ghost linkbtn" href="/api/pool-version?pack=${encodeURIComponent(p.packId)}&amp;v=${p.latest.version}" target="_blank" rel="noopener">Card List</a>
       <button class="mini ghost" type="button" data-hash-check="${esc(JSON.stringify({ packId: p.packId, version: p.latest.version, poolHash: p.latest.poolHash }))}">Check the Hash</button>
       <span class="vr" aria-live="polite"></span></div>
       <p class="fine">Cards join or leave this pool only in a published restock (${p.versions.toLocaleString("en-US")} so far). Every opening records the version it drew from.</p>`
    : `<p class="fine">This pack has no published pool version yet. Its first restock will be listed here with its card list and fingerprint.</p>`;
  return `<section class="proof" id="pack-proof" aria-labelledby="pack-proof-h"><p class="kicker">Provably Fair</p>
    <h2 id="pack-proof-h">Proof for ${esc(p.title)}</h2><p>${rule}</p>${version}
    <div class="sum"><span>Paid Openings With a Verified Shuffle Record</span><b>${p.openings.toLocaleString("en-US")}</b></div></section>`;
}

async function page(customerId: string | null, flash?: { ok?: string; error?: string }, proof?: Proof | null) {
  const msg = flash?.error ? `<p class="err" role="alert">${esc(flash.error)}</p>` : flash?.ok ? `<p class="note" role="status">${esc(flash.ok)}</p>` : "";
  const css = `<style>main{max-width:760px}h2{font:800 1.2rem 'Cardbit Outfit',system-ui,sans-serif;margin:26px 0 6px}
  .steps{padding-left:1.2rem}.steps li{margin:6px 0}code,.mono{font-family:ui-monospace,Menlo,monospace;font-size:.82rem;word-break:break-all}
  .op{border:1px solid var(--line);border-radius:12px;padding:12px 14px;margin:10px 0}.op h3{margin:0 0 6px;font-size:1rem}
  .row{display:flex;gap:8px}.row input{flex:1}.mini{padding:0 18px;border:0;border-radius:10px;background:var(--accent);color:var(--on-accent);font:800 .95rem 'Cardbit Outfit',system-ui,sans-serif;cursor:pointer}
  .ghost{background:transparent;color:var(--accent);border:2px solid var(--accent)}.vr{display:block;margin-top:6px}
  .proof{border:1px solid var(--accent);border-radius:14px;padding:14px 16px;margin:18px 0}.proof h2{margin-top:2px}
  .kicker{margin:0;color:var(--accent);font:800 .78rem 'Cardbit Outfit',system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase}
  .row.wrap{flex-wrap:wrap;align-items:center}.row.wrap .vr{flex-basis:100%}.mini{min-height:40px}.linkbtn{display:inline-flex;align-items:center;text-decoration:none}</style>`;
  const proofHtml = proof ? proofBlock(proof) : "";
  const back = proof ? `<p class="fine"><a href="/packs/${encodeURIComponent(proof.packId)}">Back to ${esc(proof.title)}</a></p>` : `<p class="fine"><a href="/">Back to Cardbit</a></p>`;
  if (!customerId) {
    return simplePage(
      "Verified Shuffle",
      `${css}<h1>Verified Shuffle</h1><p class="sub">Every pack opening can be checked by you.</p>${proofHtml}${withFridayCopy(withMadnessCopy(SHUFFLE_HOW))}
       <a class="btn" href="/sign-in?return_to=${encodeURIComponent(proof ? `${PATH}?pack=${proof.packId}` : PATH)}">Sign In to See Your Seeds</a>${verifierScript()}`,
      "",
      { index: PATH, description: "Verified Shuffle: how every Cardbit pack opening can be checked, with the seeds and pool behind each pull." },
    );
  }
  const v = await fairView(db, customerId, 50, proof?.packId);
  const ops = v.openings.length
    ? v.openings
        .map((o) => {
          const when = new Date(o.at).toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
          const data = o.serverSeed && !o.sealed ? esc(JSON.stringify({ serverSeed: o.serverSeed, serverSeedHash: o.serverSeedHash, clientSeed: o.clientSeed, nonce: o.nonce, poolIds: o.poolIds, pickIds: o.pickIds, packId: o.packId, poolVersion: o.poolVersion, poolVersions: o.poolVersions, drawRule: o.drawRule, poolGroups: o.poolGroups, drawCap: o.drawCap, drawFloor: o.drawFloor })) : "";
          return `<div class="op"><h3>${esc(o.packTitle)} · ${esc(when)} CT</h3>
            <div class="fine">${o.poolVersion ? `Pool version <a href="/api/pool-version?pack=${encodeURIComponent(o.packId)}&amp;v=${o.poolVersion}">${o.poolVersion}</a> · ` : ""}${o.drawRule === 4 ? `Different-items rule${o.drawCap ? `, at most ${o.drawCap.max} Japanese` : ""}, at least ${(o.drawFloor?.min ?? 0).toLocaleString("en-US")} Cardbits in the box${o.drawFloor?.redraws ? ` (picked again ${o.drawFloor.redraws === 1 ? "once" : `${o.drawFloor.redraws} times`})` : ""} · ` : o.drawRule === 3 ? `Different-cards rule, at most ${o.drawCap?.max ?? 3} Japanese · ` : o.drawRule === 2 ? "Different-cards rule · " : ""}Nonce ${o.nonce} · Client seed <span class="mono">${esc(o.clientSeed)}</span></div>
            <div class="fine">Fingerprint <span class="mono">${esc(o.serverSeedHash)}</span></div>
            ${o.sealed ? `<div class="fine">Open this pack to see its cards.</div>` : `<div class="fine">Cards: ${esc(o.picks.join(", "))} (from ${o.poolIds.length} left in the pack)</div>`}
            ${o.serverSeed ? `<div class="fine">Server seed <span class="mono">${esc(o.serverSeed)}</span></div>` : `<div class="fine">Server seed hidden until you reveal it.</div>`}
            ${data ? `<button class="mini ghost" type="button" data-verify="${data}">Verify</button><span class="vr" aria-live="polite"></span>` : ""}</div>`;
        })
        .join("")
    : `<p class="fine">${proof ? `No openings of ${esc(proof.title)} yet. Your first paid one will appear here.` : "No openings yet. Your first paid opening will appear here."}</p>`;
  return simplePage(
    "Verified Shuffle",
    `${css}<h1>Verified Shuffle</h1><p class="sub">Every pack opening can be checked by you.</p>${msg}${proofHtml}
     <h2>Your Current Seeds</h2>
     <div class="sum"><span>Server seed fingerprint</span></div><p class="mono">${esc(v.active.serverSeedHash)}</p>
     <div class="sum"><span>Next opening number (nonce)</span><b>${v.active.nonce}</b></div>
     <form method="post"><label for="cs">Client Seed</label><div class="row"><input id="cs" name="clientSeed" maxlength="64" value="${esc(v.active.clientSeed)}">
       <button class="mini" name="op" value="client">Save</button></div></form>
     <form method="post"><button class="btn" name="op" value="rotate">Reveal &amp; New Seed</button>
       <p class="fine">Shows the current secret seed so you can verify past openings, then starts a fresh one.</p></form>
     <h2>${proof ? `Your ${esc(proof.title)} Openings` : "Your Openings"}</h2>${ops}${proof ? `<p class="fine"><a href="${PATH}">See all your openings</a></p>` : ""}${withFridayCopy(withMadnessCopy(SHUFFLE_HOW))}${back}${verifierScript()}`,
  );
}

/** ?pack=<id> from a pack page's Provably Fair badge. Unknown ids just show the general page. */
async function proofFor(request: Request) {
  const id = (new URL(request.url).searchParams.get("pack") || "").slice(0, 100);
  return /^[A-Za-z0-9_-]+$/.test(id) ? packProof(db, id) : null;
}

export async function loader({ request }: LoaderFunctionArgs) {
  if (!on()) return new Response("Not found", { status: 404 });
  const [customer, proof] = await Promise.all([currentCustomer(db, request), proofFor(request)]);
  return htmlResponse(await page(customer?.id ?? null, undefined, proof));
}

export async function action({ request }: ActionFunctionArgs) {
  if (!on()) return new Response("Not found", { status: 404 });
  if (!sameOrigin(request)) return new Response("Forbidden", { status: 403 });
  const customer = await currentCustomer(db, request);
  if (!customer) return new Response(null, { status: 303, headers: { Location: `/sign-in?return_to=${encodeURIComponent(PATH)}` } });
  const fd = await request.formData();
  const proof = await proofFor(request);
  try {
    if (fd.get("op") === "client") {
      await setClientSeed(db, customer.id, String(fd.get("clientSeed") || ""));
      return htmlResponse(await page(customer.id, { ok: "Client seed saved for your next opening." }, proof));
    }
    if (fd.get("op") === "rotate") {
      await rotateSeed(db, customer.id);
      return htmlResponse(await page(customer.id, { ok: "Seed revealed. Press Verify on any opening below." }, proof));
    }
    throw new FairInputError("Choose an option.");
  } catch (e) {
    if (e instanceof FairInputError) return htmlResponse(await page(customer.id, { error: e.message }, proof), 400);
    throw e;
  }
}
