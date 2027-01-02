/* Render only the edition art and the cards in the supplied result. */
(function install(root) {
  'use strict';
  const W = 1080, H = 1920;
  function photo(src) {
    if (!src) return Promise.resolve(null);
    /* SITE */ if (/^https:\/\/(product-images|tcgplayer-cdn)\.tcgplayer\.com\//.test(src)) src = '/api/card-image?u=' + encodeURIComponent(src);
    return new Promise(resolve => {
      const im = new Image();
      if (!/^(data:|blob:|file:)/i.test(src)) im.crossOrigin = 'anonymous';
      const settle = value => { clearTimeout(timer); im.onload = im.onerror = null; resolve(value); };
      const timer = setTimeout(() => settle(null), 7500);
      im.onload = () => settle(im); im.onerror = () => settle(null); im.src = src;
    });
  }
  /* SITE F5 (Trevor, Nov 30 2026): a 9:16 Story image of the hit, in the cardbit look: nebula tinted to the
     featured card's tier, the card big and centered with its tier and condition, Latch cheering, the edition, the
     rest of the pull underneath and cardbit.com. No values. */
  const TIER = {common:['Common','#e8eefc'],uncommon:['Uncommon','#62e987'],rare:['Rare','#538fff'],epic:['Epic','#b47aff'],legendary:['Legendary','#ff9b3c'],master:['Legendary','#ff9b3c'],mythic:['Mythic','#ff2bd6']};
  const RANK = ['common','uncommon','rare','epic','legendary','mythic'];
  const tierOf = c => TIER[String(c.tier||'').toLowerCase()] || null;
  const rankOf = c => { const k=String(c.tier||'').toLowerCase(); return k==='master'?4:RANK.indexOf(k); };
  /* SITE Dec 7 2026: the site's own fonts (Trevor: match the site's theme, fonts and text colours). */
  const FONT = "'Cardbit Outfit','Cardbit Outfit Fallback',system-ui,sans-serif", BODY = "'Cardbit Atkinson','Cardbit Atkinson Fallback',system-ui,sans-serif";
  const fontsReady = () => Promise.race([Promise.all(["800 40px 'Cardbit Outfit'","700 30px 'Cardbit Atkinson'","400 30px 'Cardbit Atkinson'"].map(f => document.fonts?.load?.(f) || null)).catch(() => null), new Promise(r => setTimeout(r, 2500))]);
  function poster({edition, cards, faces, wrap, logo, latch, emblem, index, ref, mode}) {
    const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
    const g = canvas.getContext('2d');
    if (!g) throw Error('Image Export Is Unavailable in This Browser.');
    const face = cards[index], t = tierOf(face), accent = t ? t[1] : '#3fd6e8';
    function type(str,x,y,size,weight,color,max,font=FONT,align='left') {
      g.textAlign=align; g.fillStyle=color; g.font=weight+' '+size+'px '+font;
      while (size>17 && g.measureText(str).width>max) {size--;g.font=weight+' '+size+'px '+font;}
      g.fillText(str,x,y,max); g.textAlign='left';
    }
    function frame(x,y,w,h,r) {
      g.beginPath(); g.moveTo(x+r,y); g.arcTo(x+w,y,x+w,y+h,r); g.arcTo(x+w,y+h,x,y+h,r);
      g.arcTo(x,y+h,x,y,r); g.arcTo(x,y,x+w,y,r); g.closePath();
    }
    function fit(im,x,y,w,h){const s=Math.min(w/im.naturalWidth,h/im.naturalHeight),iw=im.naturalWidth*s,ih=im.naturalHeight*s;return [x+(w-iw)/2,y+(h-ih)/2,iw,ih];}
    function image(im,x,y,w,h,r=0) {
      if (!im) return null;
      const [left,top,iw,ih]=fit(im,x,y,w,h);
      g.save();if(r){frame(left,top,iw,ih,r);g.clip();}g.drawImage(im,left,top,iw,ih);g.restore();
      return [left,top,iw,ih];
    }
    function card(im,c,x,y,w,h,large) {
      const r=large?26:10;
      if(im){const box=image(im,x,y,w,h,r);const tc=tierOf(c);if(box&&tc){g.save();g.lineWidth=large?8:4;g.strokeStyle=tc[1];frame(box[0],box[1],box[2],box[3],r);g.stroke();g.restore();}return;}
      const bg=g.createLinearGradient(x,y,x+w,y+h);bg.addColorStop(0,'#1b2c33');bg.addColorStop(1,'#0b1417');
      g.fillStyle=bg;frame(x,y,w,h,r);g.fill();
      type(c.name,x+w*.08,y+h*.51,large?48:16,800,'#f6f8fa',w*.84);
      type(c.number||'',x+w*.08,y+h*.57,large?26:13,600,'#a7ced2',w*.84,BODY);
    }
    /* SITE Dec 7 2026 (Trevor): two looks, both clearly cardbit. "With My Bonus Code" adds a big panel with the
       collector's invite code ("Use Code XXXX" for the friend bonus); "Just My Pull" has no offer on it. */
    const BG='#101619',PANEL='#161e21',LINE='#344145',CYAN='#00e6e1',TEXT='#f6faf9',MUTED='#b6c4c5',INK='#092022'; // site theme (--cb-*)
    const spaced=(px)=>{try{g.letterSpacing=px+'px';}catch{}};
    const promo=!!ref&&mode!=='plain';
    // Sky: navy with a cobalt glow up top and the tier's colour behind the card.
    const bg=g.createLinearGradient(0,0,0,H);bg.addColorStop(0,'#0d1316');bg.addColorStop(.5,BG);bg.addColorStop(1,'#0a0f11');g.fillStyle=bg;g.fillRect(0,0,W,H);
    const neb=(x,y,r,c,a)=>{const n=g.createRadialGradient(x,y,0,x,y,r);n.addColorStop(0,c);n.addColorStop(1,'rgba(0,0,0,0)');g.globalAlpha=a;g.fillStyle=n;g.fillRect(0,0,W,H);g.globalAlpha=1;};
    neb(540,90,600,CYAN,.16);neb(540,720,640,accent,.26);neb(120,1500,520,CYAN,.08);if(promo)neb(940,1660,560,CYAN,.10);
    for(let i=0;i<150;i++){const x=(i*733%W),y=(i*1291%H),s=(i%7===0)?2.4:1.2;g.fillStyle='rgba(255,255,255,'+(.12+(i%5)*.07)+')';g.fillRect(x,y,s,s);}
    // Frame: the site's border colour inset from the edge, with cyan corner marks.
    g.lineWidth=3;g.strokeStyle=LINE;frame(26,26,W-52,H-52,44);g.stroke();
    g.strokeStyle=CYAN;g.lineWidth=6;g.lineCap='round';
    for(const [x,y,dx,dy] of [[26,110,0,-1],[110,26,-1,0],[W-26,110,0,-1],[W-110,26,1,0],[26,H-110,0,1],[110,H-26,-1,0],[W-26,H-110,0,1],[W-110,H-26,1,0]]){g.beginPath();g.moveTo(x,y);g.lineTo(x+dx*40,y+dy*40);g.stroke();}
    g.lineCap='butt';
    // Header: the cardbit lockup, then the tier pill and the pack name.
    if(logo)image(logo,(W-470)/2,78,470,94);else type('cardbit',540,150,84,800,'#ffffff',470,FONT,'center');
    let y=214;
    if(t){g.font='800 28px '+FONT;spaced(3);const label=t[0].toUpperCase()+' PULL',pw=g.measureText(label).width+60;g.fillStyle=accent;frame((W-pw)/2,y,pw,54,27);g.fill();type(label,540,y+38,28,800,INK,pw,FONT,'center');spaced(0);y+=54;}
    type(/\bpack$/i.test(edition)?edition:edition+' Pack',540,y+52,36,800,TEXT,900,FONT,'center');
    // The card, the pack it came from tilted behind it, and Latch.
    const cw=promo?500:600,ch=Math.round(cw*1.396),cx=(W-cw)/2,cy=y+86;
    if(wrap){g.save();g.globalAlpha=.9;g.translate(cx-30,cy+ch*.55);g.rotate(-.2);image(wrap,-150,-260,250,500);g.restore();}
    g.save();g.shadowColor=accent;g.shadowBlur=110;g.fillStyle='rgba(0,0,0,.01)';frame(cx,cy,cw,ch,28);g.fill();g.restore();
    g.save();g.shadowColor='rgba(0,0,0,.65)';g.shadowBlur=44;g.shadowOffsetY=26;card(faces[index],face,cx,cy,cw,ch,true);g.restore();
    // Latch, upright beside the card: cheering the hit on the plain poster, presenting it on the bonus one.
    if(latch){const lw=promo?280:250,lh=Math.round(lw*latch.height/latch.width),lx=promo?cx+cw-96:cx+cw-60,ly=cy+ch-lh+(promo?34:30);
      g.save();g.shadowColor='rgba(0,0,0,.6)';g.shadowBlur=30;g.shadowOffsetY=14;g.drawImage(latch,lx,ly,lw,lh);g.restore();}
    y=cy+ch+78;
    type(face.name,540,y,60,800,TEXT,920,FONT,'center');
    type([face.set,face.number,face.condition].filter(Boolean).join('  ·  '),540,y+48,30,700,MUTED,920,BODY,'center');
    y+=82;
    if(cards.length>1){
      const gap=14,n=Math.min(cards.length,6),slot=promo?84:104,h=slot*1.4,total=n*slot+(n-1)*gap,x0=(W-total)/2;
      cards.slice(0,n).forEach((c,i)=>{const x=x0+i*(slot+gap);card(faces[i],c,x,y,slot,h,false);if(i===index){g.fillStyle=accent;g.fillRect(x+slot*.25,y+h+10,slot*.5,5);}});
      y+=h+28;
    }
    if(promo){
      // Bonus panel: "+40%  Bonus Cardbits / on Your First Top-Up of $10 or More", then USE CODE XXXX.
      const pct=(Number(ref.friendPct)||0)+(Number(ref.firstTopupPct)||0), min='$'+Math.round((Number(ref.minTopupBits)||1000)/100);
      const py=Math.max(y+4,H-70-510),ph=H-70-py,px=70,pw=W-140;
      g.save();g.shadowColor='rgba(0,230,225,.35)';g.shadowBlur=56;
      const pg=g.createLinearGradient(0,py,0,py+ph);pg.addColorStop(0,'#1a2629');pg.addColorStop(1,PANEL);g.fillStyle=pg;frame(px,py,pw,ph,38);g.fill();g.restore();
      g.lineWidth=4;g.strokeStyle=CYAN;frame(px,py,pw,ph,38);g.stroke();
      const top=py+34;
      spaced(3);type('NEW TO CARDBIT? GET A BONUS',540,top+26,26,800,CYAN,pw-80,FONT,'center');spaced(0);
      if(pct>0){
        g.font='800 156px '+FONT;const big='+'+pct+'%',bw=Math.min(g.measureText(big).width,400),gx=px+56;
        type(big,gx,top+184,156,800,CYAN,400);
        const tx=gx+bw+32,tw=px+pw-48-tx;
        type('Bonus Cardbits',tx,top+112,48,800,TEXT,tw);
        type('on Your First Top-Up',tx,top+156,32,700,MUTED,tw,BODY);
        type('of '+min+' or More',tx,top+196,32,700,MUTED,tw,BODY);
      }else type('Bonus Cardbits When You Join',540,top+140,56,800,TEXT,pw-80,FONT,'center');
      const ky=top+228,kh=120,kx=px+44,kw=pw-88;
      g.fillStyle='rgba(0,230,225,.08)';frame(kx,ky,kw,kh,22);g.fill();
      g.save();g.setLineDash([16,12]);g.lineWidth=3;g.strokeStyle=CYAN;frame(kx,ky,kw,kh,22);g.stroke();g.restore();
      spaced(2);type('USE CODE',kx+36,ky+kh/2+12,32,800,CYAN,210);spaced(8);
      type(String(ref.code),kx+kw-36,ky+kh/2+28,80,800,TEXT,kw-300,FONT,'right');spaced(0);
      type('at cardbit.com  ·  New Accounts',540,ky+kh+52,30,700,MUTED,pw-80,BODY,'center');
    }else{
      // Brand bar: emblem, "Open Pokémon Packs Online", cardbit.com.
      const by=Math.max(y+10,H-70-190),bh=H-70-by,bx=70,bw=W-140;
      g.fillStyle=PANEL;frame(bx,by,bw,bh,36);g.fill();
      g.lineWidth=3;g.strokeStyle=LINE;frame(bx,by,bw,bh,36);g.stroke();
      const es=Math.min(bh-48,118);
      if(emblem)image(emblem,bx+40,by+(bh-es)/2,es*.85,es);
      const tx=bx+40+es*.85+34,tw=bx+bw-40-tx;
      type('Open Pokémon Packs Online',tx,by+bh/2-6,44,800,TEXT,tw);
      type('cardbit.com',tx,by+bh/2+44,40,800,CYAN,tw);
    }
    return canvas;
  }
  function open(ctx, edition, input, wrapper, opts) {
    const cards=input.map(c=>({name:c.name||c.title||'Card',number:c.number||'',set:c.set||c.setName||'',tier:c.tier||c.tierLabel||'',condition:c.condition||'',
      src:c.faceURL||(c.file?ctx.asset(c.file):ctx.artURL(c))}));
    if(!cards.length)return;
    /* SITE F5: feature the best pull first */ let best=0; cards.forEach((c,i)=>{if(rankOf(c)>rankOf(cards[best]))best=i;});
    ctx.modal('<h2>Share This Pull</h2><p class="cb-sub">Choose the Card to Feature in Your Image.</p>'+
      '<div class="cb-share-grid"><div class="cb-poster" data-poster aria-busy="true"></div><div><fieldset class="cb-picks"><legend>Featured Card</legend>'+
      cards.map((c,i)=>'<label><input type="radio" name="share-card" value="'+i+'" '+(i===best?'checked':'')+'><span>'+ctx.esc(c.name)+'</span></label>').join('')+
      '</fieldset><fieldset class="cb-picks" data-share-style hidden><legend>Image Style</legend><label><input type="radio" name="share-style" value="code" checked><span>With My Bonus Code</span></label><label><input type="radio" name="share-style" value="plain"><span>Just My Pull</span></label></fieldset><p data-export-note role="status">Preparing the Image…</p><p class="cb-share-reward cb-share-hit" data-share-hit role="status" hidden></p><p class="cb-share-reward" data-share-reward role="status" hidden></p><div class="cb-actions"><button type="button" class="cb-primary" data-send hidden>Share Image</button><button type="button" class="cb-secondary" data-save disabled>Save PNG</button><button type="button" class="cb-secondary" data-copy-invite hidden>Copy Link</button></div><p class="cb-share-invite" data-share-invite role="status" hidden></p><div class="cb-share-replay" data-share-replay hidden><p>Share a Replay: Friends Watch This Rip Play Again, Then Open Their Own.</p><div class="cb-actions"><button type="button" class="cb-secondary" data-replay-link>Share Replay Link</button><button type="button" class="cb-secondary" data-replay-video hidden>Save Video</button></div><p data-replay-note role="status"></p></div></div></div>');
    const dialog=ctx.dialog();dialog.classList.add('cb-share-dialog');dialog.setAttribute('aria-label','Share This Pull');
    const stage=dialog.querySelector('[data-poster]'),note=dialog.querySelector('[data-export-note]'),save=dialog.querySelector('[data-save]'),send=dialog.querySelector('[data-send]');
    let index=best,token=0,file=null,pictures=null,ref=null,mode='code';
    const fetchPictures=()=>Promise.all([fontsReady()].concat([Promise.all(cards.map(c=>photo(c.src))),photo(wrapper),photo('/site/assets/cardbit-brand-lockup.webp').then(im=>im||photo(ctx.asset('brand-lockup.webp'))),photo(ctx.asset('latch-share-present.webp')),photo(ctx.asset('brand-emblem.png')),photo(ctx.asset('latch-share-cheer.webp'))])).then(r=>r.slice(1));
    async function draw() {
      const id=++token;file=null;save.disabled=true;send.hidden=true;stage.setAttribute('aria-busy','true');
      try{
        const [faces,wrap,logo,present,emblem,cheer]=await pictures,latch=mode==='plain'?(cheer||present):(present||cheer);
        if(!dialog.isConnected || id!==token)return;
        const canvas=poster({edition,cards,faces,wrap,logo,latch,emblem,index,ref,mode});
        canvas.setAttribute('role','img');canvas.setAttribute('aria-label','Share Image Featuring '+cards[index].name+' with '+cards.length+' pulls');stage.replaceChildren(canvas);
        const blob=await new Promise((ok,fail)=>canvas.toBlob(b=>b?ok(b):fail(Error('PNG Export Failed.')),'image/png'));
        if(!dialog.isConnected || id!==token)return;
        const slug=cards[index].name.normalize('NFKD').replace(/[^a-zA-Z0-9]+/g,'-').replace(/^-|-$/g,'').toLowerCase();
        file=new File([blob],'cardbit-'+slug+'-pull.png',{type:'image/png'});
        save.disabled=false;send.hidden=!(navigator.canShare && navigator.canShare({files:[file]}));
        const missing=faces.filter(im=>!im).length;
        note.textContent=missing?'Artwork Unavailable for '+missing+' of '+cards.length+'. The image includes their card details.':'1080 × 1920 PNG';
        if(missing){const retry=document.createElement('button');retry.type='button';retry.className='cb-textlink';retry.textContent='Retry Artwork';retry.onclick=()=>{note.textContent='Loading Artwork…';pictures=fetchPictures();draw();};note.append(' ',retry);}
      }catch{if(id===token)note.textContent='The Image Could Not Be Prepared. Close and Reopen to Try Again.';}
      finally{if(id===token)stage.setAttribute('aria-busy','false');}
    }
    dialog.addEventListener('change',e=>{if(e.target.name==='share-card'){index=Number(e.target.value);draw();}else if(e.target.name==='share-style'){mode=e.target.value==='plain'?'plain':'code';syncInvite();draw();}});
    /* SITE daily share reward (Trevor, Dec 4 2026): click-only, once per Central day, XP + Sparks, never Cardbits. */
    const signedIn=()=>!!root.CardbitSiteSession?.signedIn;
    const reward=dialog.querySelector('[data-share-reward]');
    const fmt=n=>Number(n).toLocaleString('en-US');
    const what=r=>[r.sparks?'+'+fmt(r.sparks)+' Sparks':'',r.xp?'+'+fmt(r.xp)+' XP':''].filter(Boolean).join(' and ');
    let rewardOpen=false;
    if(signedIn()&&reward)fetch('/api/share-reward',{credentials:'same-origin',headers:{Accept:'application/json'}}).then(r=>r.ok?r.json():null).then(r=>{
      if(!r||!r.on||!dialog.isConnected)return;
      if(r.claimed){reward.textContent='Daily Share Reward Earned Today. Come Back Tomorrow.';}
      else{rewardOpen=true;reward.textContent='Share or Save Once Today for '+what(r)+'.';}
      reward.hidden=false;
    }).catch(()=>{});
    async function claimReward(){
      if(!rewardOpen||!signedIn())return;rewardOpen=false;
      try{
        const r=await fetch('/api/share-reward',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({action:'claim'})});
        const out=r.ok?await r.json():null;
        if(out&&reward&&dialog.isConnected){reward.textContent=out.already?'Daily Share Reward Earned Today. Come Back Tomorrow.':'Daily Share Reward: '+what(out)+' Added.';reward.classList.add('is-earned');}
        if(out&&!out.already)root.CardbitSparks?.sync();
        if(out&&!out.already)root.CardbitStore?.state?.().catch?.(()=>{});
      }catch{rewardOpen=true;}
    }
    save.onclick=()=>{if(!file)return;claimReward();claimHit();const url=URL.createObjectURL(file),a=document.createElement('a');a.href=url;a.download=file.name;dialog.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);};
    send.onclick=async()=>{if(!file)return;try{await navigator.share({files:[file],title:'My Cardbit Pull',text:shareText()});claimReward();claimHit();}catch(e){if(e.name!=='AbortError')note.textContent='Sharing Is Unavailable Here. Use Save PNG.';}};
    /* SITE Dec 7 2026 (Trevor: put a share button on every big pull with the referral link built in): signed-in
       collectors get their invite link on the image, in the share text and behind Copy Invite Link. */
    const copyBtn=dialog.querySelector('[data-copy-invite]'),inviteNote=dialog.querySelector('[data-share-invite]');
    const inviteText=()=>{const c=cards[index],p=(Number(ref.friendPct)||0)+(Number(ref.firstTopupPct)||0);
      return 'I just pulled '+c.name+' on Cardbit! '+(ref.friendPct?'New to Cardbit? Sign up with my code '+ref.code+' and get +'+p+'% Bonus Cardbits on your first top-up of $'+fmt(ref.minTopupBits/100)+'+: ':'New to Cardbit? Sign up with my code '+ref.code+': ')+(hitLink||replayLink||ref.link);};
    // Share text: the invite version when it's on, else the plain line. A Shared Hit link (it carries the invite code
    // too) replaces the bare cardbit.com so the visit can be counted.
    const shareText=()=>ref&&mode!=='plain'?inviteText():'I just pulled '+cards[index].name+' on Cardbit! '+(hitLink||replayLink||'cardbit.com');
    function syncInvite(){
      copyBtn.hidden=!(hitLink||replayLink||(ref&&mode!=='plain'));
      if(!ref)return;const plain=mode==='plain',v=ref,p=(Number(v.friendPct)||0)+(Number(v.firstTopupPct)||0);
      inviteNote.textContent=plain?'No Offer on This One. Switch to With My Bonus Code to Earn '+fmt(v.bits)+' Cardbits per Friend Who Buys.':'Your Code '+v.code+' Is on the Image. Friends Get +'+p+'% on a First Top-Up of $'+fmt(v.minTopupBits/100)+'+, and You Get '+fmt(v.bits)+' Cardbits for Each One.';
    }
    if(signedIn())referral().then(v=>{
      if(!v||!dialog.isConnected)return;ref=v;
      dialog.querySelector('[data-share-style]').hidden=false;inviteNote.hidden=false;syncInvite();draw();
    });
    copyBtn.onclick=async()=>{if(!ref&&!hitLink)return;claimHit();try{await navigator.clipboard.writeText(shareText());inviteNote.hidden=false;inviteNote.textContent=hitLink||replayLink?'Message and Link Copied. Paste It With Your Image, or Add the Link as a Story Link Sticker.':'Invite Message Copied. Paste It With Your Image.';}catch{inviteNote.hidden=false;inviteNote.textContent=hitLink||replayLink||ref.link;}};
    /* SITE Shared Hit (Trevor, Dec 12 2026): a paid opening with a Rare-or-better card worth 2,000+ Cardbits earns
       200 Bonus Cardbits once for sharing it. The server says whether this opening qualifies and makes its own link
       (cardbit.com/h/...); in the default mode it pays when someone else opens that link, else on the Share tap. */
    const hitNote=dialog.querySelector('[data-share-hit]');
    let hitLink=null,hitInfo=null,hitAsked=false;
    const hitBits=v=>fmt(v.bits)+' Bonus Cardbits';
    function paintHit(v,justPaid){
      if(!hitNote||!dialog.isConnected)return;hitInfo=v;
      if(v.status==='paid'){hitNote.textContent=(justPaid?'Shared Hit Reward Added: +':'Shared Hit Reward Earned: +')+fmt(v.paidBits||v.bits)+' Bonus Cardbits.';hitNote.classList.add('is-earned');}
      else if(v.capped){hitNote.textContent='Today’s Shared Hit Bonus Is Earned. Share All You Like; the Next Bonus Opens Tomorrow.';}
      else if(v.reason==='locked'){hitNote.textContent='Shared Hit Rewards Unlock With Your First Top-Up.';}
      else if(v.reason==='daily_done'){hitNote.textContent='Today’s Shared Hit Bonus Is Earned. Share All You Like; the Next Bonus Opens Tomorrow.';}
      else if(!v.eligible){hitNote.hidden=true;return;}
      else if(v.mode==='tap'){hitNote.textContent='Big Hit! Share or Save It for +'+hitBits(v)+'.';}
      else{hitNote.textContent=(v.status==='pending'&&hitAsked?'Shared! You’ll Get +'+hitBits(v)+' When a Friend Opens Your Link.':'Big Hit! Share It for +'+hitBits(v)+'. They’re Added When a Friend Opens Your Link.');}
      hitNote.hidden=false;
    }
    async function hitPost(action){
      const r=await fetch('/api/share-hit',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({action,opening:opts.openingId})});
      return r.ok?r.json():null;
    }
    async function claimHit(){
      if(!hitInfo||!hitInfo.eligible||hitInfo.status==='paid'||hitAsked)return;hitAsked=true;
      try{const out=await hitPost('start');if(out&&out.ok){if(out.link)hitLink=out.link;paintHit({...hitInfo,...out},out.paidNow>0);if(out.paidNow>0)root.CardbitStore?.state?.().catch?.(()=>{});}}catch{hitAsked=false;}
    }
    if(signedIn()&&opts&&opts.openingId)fetch('/api/share-hit?opening='+encodeURIComponent(opts.openingId),{credentials:'same-origin',headers:{Accept:'application/json'}}).then(r=>r.ok?r.json():null).then(async v=>{
      if(!v||!v.hit||!dialog.isConnected)return;
      if(v.link)hitLink=v.link;paintHit(v);
      // The link exists before the Share tap, so the share sheet opens straight away (no wait inside the tap).
      if(v.eligible&&!v.link&&v.mode!=='tap'){const out=await hitPost('link').catch(()=>null);if(out&&out.ok&&out.link&&dialog.isConnected){hitLink=out.link;}}
      syncInvite();
    }).catch(()=>{});
    /* SITE Rip Replays (Trevor, Dec 12 2026): every saved opening can be shared as a replay link (cardbit.com/r/...)
       that plays it again for anyone, plus a short video of the rip. A Shared Hit link lands on the same replay. */
    const rBox=dialog.querySelector('[data-share-replay]'),rLink=dialog.querySelector('[data-replay-link]'),rVid=dialog.querySelector('[data-replay-video]'),rNote=dialog.querySelector('[data-replay-note]');
    let replayLink=null,making=false;
    const R=root.CardbitReplay;
    if(R&&rBox&&signedIn()&&opts&&opts.openingId){
      R.link(opts.openingId).then(out=>{if(!dialog.isConnected)return;replayLink=out.link;rBox.hidden=false;rVid.hidden=!R.videoSupported();syncInvite();})
        .catch(e=>{if(!dialog.isConnected||!e||!e.code||e.code==='off'||e.code==='not_found')return;rBox.hidden=false;rLink.disabled=true;rNote.textContent=e.message;});
      rLink.onclick=async()=>{
        const url=hitLink||replayLink;if(!url)return;claimHit();
        const title='Watch My '+edition+' Rip on Cardbit';
        try{if(navigator.share){await navigator.share({title,text:'I just pulled '+cards[index].name+' on Cardbit! Watch the rip:',url});rNote.textContent='Replay Shared.';return;}}catch(e){if(e&&e.name==='AbortError')return;}
        rNote.textContent=await R.copy(url)?'Replay Link Copied: '+url:url;
      };
      rVid.onclick=async()=>{
        if(making)return;making=true;rVid.disabled=true;
        try{
          const vc=input.map((c,i)=>({name:cards[i].name,set:cards[i].set,condition:cards[i].condition,tier:cards[i].tier,image:c.image||cards[i].src}));
          const file=await R.video({edition:{name:edition,image:wrapper,color:opts.color||''},cards:vc,onProgress:(k,m)=>{rNote.textContent=m+(k>0&&k<1?' '+Math.round(k*100)+'%':'');}});
          const how=await R.deliver(file,'My Cardbit Rip');claimReward();claimHit();
          rNote.textContent=how==='saved'?'Video Saved. Post It With Your Replay Link'+(hitLink||replayLink?': '+(hitLink||replayLink):'.'):how==='shared'?'Video Shared.':'Video Ready. Tap Save Video Again to Share It.';
        }catch(e){rNote.textContent=(e&&e.message)||'The Video Couldn’t Be Made. Use Share Replay Link Instead.';}
        finally{making=false;rVid.disabled=false;}
      };
    }
    pictures=fetchPictures();draw();
  }
  let referralAsk=null;
  function referral(){
    referralAsk=referralAsk||fetch('/api/referral',{credentials:'same-origin',headers:{Accept:'application/json'}}).then(r=>r.ok?r.json():null).then(v=>v&&v.on&&v.code?v:null).catch(()=>null);
    return referralAsk.then(v=>{if(!v)referralAsk=null;return v;});
  }
  root.CardbitSharePull=Object.freeze({open});
})(window);

