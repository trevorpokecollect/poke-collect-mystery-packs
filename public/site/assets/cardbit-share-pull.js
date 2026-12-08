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
  const TIER = {common:['Common','#e8eefc'],uncommon:['Uncommon','#62e987'],rare:['Rare','#538fff'],epic:['Epic','#b47aff'],legendary:['Legendary','#ff9b3c'],master:['Legendary','#ff9b3c']};
  const RANK = ['common','uncommon','rare','epic','legendary'];
  const tierOf = c => TIER[String(c.tier||'').toLowerCase()] || null;
  const rankOf = c => { const k=String(c.tier||'').toLowerCase(); return k==='master'?4:RANK.indexOf(k); };
  const FONT = "'Cardbit Outfit','Outfit',system-ui,sans-serif", BODY = "'Atkinson Hyperlegible Next','Atkinson Hyperlegible',system-ui,sans-serif";
  function poster({edition, cards, faces, wrap, logo, latch, index, ref}) {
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
    /* SITE Dec 7 2026 (Trevor: "put the referral info on the share poster … Use Code XXXX for Your Bonus"):
       the hit up top, and for a signed-in collector a big bonus panel with their invite code at the bottom. */
    // Sky: deep teal-navy with a nebula tinted to the tier.
    const bg=g.createLinearGradient(0,0,0,H);bg.addColorStop(0,'#071114');bg.addColorStop(.55,'#0a1820');bg.addColorStop(1,'#050b0d');g.fillStyle=bg;g.fillRect(0,0,W,H);
    const neb=(x,y,r,c,a)=>{const n=g.createRadialGradient(x,y,0,x,y,r);n.addColorStop(0,c);n.addColorStop(1,'rgba(0,0,0,0)');g.globalAlpha=a;g.fillStyle=n;g.fillRect(0,0,W,H);g.globalAlpha=1;};
    neb(540,640,700,accent,.34);neb(160,300,480,'#3fd6e8',.14);neb(930,1560,620,ref?'#ffb65c':'#4057f5',ref?.12:.18);
    for(let i=0;i<140;i++){const x=(i*733%W),y=(i*1291%H),s=(i%7===0)?2.4:1.2;g.fillStyle='rgba(255,255,255,'+(.15+(i%5)*.08)+')';g.fillRect(x,y,s,s);}
    const spaced=(px)=>{try{g.letterSpacing=px+'px';}catch{}};
    // Header: logo left, tier pill right.
    if(logo)image(logo,60,64,270,86);else type('cardbit',60,128,72,800,'#effcfc',300);
    if(t){g.font='800 30px '+FONT;spaced(2);const label=t[0].toUpperCase()+' PULL',pw=g.measureText(label).width+56;g.fillStyle=accent;frame(W-60-pw,74,pw,58,29);g.fill();type(label,W-60-pw/2,114,30,800,'#081014',pw,FONT,'center');spaced(0);}
    spaced(3);type(edition.toUpperCase(),540,218,30,800,'#9eeef6',900,FONT,'center');spaced(0);
    // The card, with a tier glow.
    const cw=ref?520:640,ch=Math.round(cw*1.396),cx=(W-cw)/2,cy=250;
    g.save();g.shadowColor=accent;g.shadowBlur=100;g.fillStyle='rgba(0,0,0,.01)';frame(cx,cy,cw,ch,28);g.fill();g.restore();
    g.save();g.shadowColor='rgba(0,0,0,.6)';g.shadowBlur=40;g.shadowOffsetY=24;card(faces[index],face,cx,cy,cw,ch,true);g.restore();
    if(latch){g.save();g.translate(cx+cw-30,cy+ch-40);g.rotate(.08);image(latch,-20,-170,210,240);g.restore();}
    // Name line.
    let y=cy+ch+82;
    type(face.name,540,y,62,800,'#ffffff',940,FONT,'center');
    type([face.set,face.number,face.condition].filter(Boolean).join('  ·  '),540,y+50,30,600,'#bcd2d6',940,BODY,'center');
    y+=86;
    // The rest of the pull, small.
    if(cards.length>1){
      const gap=14,n=Math.min(cards.length,6),slot=ref?92:120,h=slot*1.4,total=n*slot+(n-1)*gap,x0=(W-total)/2;
      cards.slice(0,n).forEach((c,i)=>{const x=x0+i*(slot+gap);card(faces[i],c,x,y,slot,h,false);if(i===index){g.fillStyle=accent;g.fillRect(x+slot*.25,y+h+10,slot*.5,5);}});
      y+=h+30;
    }
    if(ref){
      // Bonus panel: "+40%  Bonus Cardbits / On Your First Top-Up of $20+", then USE CODE XXXX.
      const pct=(Number(ref.friendPct)||0)+(Number(ref.firstTopupPct)||0), min='$'+Math.round((Number(ref.minTopupBits)||2000)/100);
      const py=Math.max(y+6,H-80-520),ph=H-80-py,px=56,pw=W-112;
      g.save();g.shadowColor='rgba(255,182,92,.55)';g.shadowBlur=60;
      const pg=g.createLinearGradient(0,py,0,py+ph);pg.addColorStop(0,'#1d2a45');pg.addColorStop(1,'#111a2e');g.fillStyle=pg;frame(px,py,pw,ph,40);g.fill();g.restore();
      g.lineWidth=4;g.strokeStyle='#ffb65c';frame(px,py,pw,ph,40);g.stroke();
      const top=py+40;
      spaced(3);type('NEW HERE? GET A BONUS',540,top+28,28,800,'#ffb65c',pw-80,FONT,'center');spaced(0);
      if(pct>0){
        g.font='800 168px '+FONT;const big='+'+pct+'%',bw=Math.min(g.measureText(big).width,420),gx=px+64;
        type(big,gx,top+200,168,800,'#ffb65c',420);
        const tx=gx+bw+36,tw=px+pw-56-tx;
        type('Bonus Cardbits',tx,top+122,50,800,'#ffffff',tw);
        type('on Your First Top-Up',tx,top+170,34,600,'#d9e2f2',tw,BODY);
        type('of '+min+' or More',tx,top+212,34,600,'#d9e2f2',tw,BODY);
      }else type('Bonus Cardbits When You Join',540,top+150,58,800,'#ffffff',pw-80,FONT,'center');
      // Code ticket.
      const ky=top+250,kh=128,kx=px+48,kw=pw-96;
      g.fillStyle='rgba(255,182,92,.12)';frame(kx,ky,kw,kh,24);g.fill();
      g.save();g.setLineDash([16,12]);g.lineWidth=3;g.strokeStyle='#ffb65c';frame(kx,ky,kw,kh,24);g.stroke();g.restore();
      spaced(2);type('USE CODE',kx+40,ky+kh/2+12,34,800,'#ffb65c',220);spaced(8);
      type(String(ref.code),kx+kw-40,ky+kh/2+30,84,800,'#ffffff',kw-320,FONT,'right');spaced(0);
      type('at cardbit.com  ·  New Accounts',540,ky+kh+56,32,700,'#e9eef8',pw-80,BODY,'center');
    }else{
      g.fillStyle='rgba(63,214,232,.14)';frame(270,H-170,540,74,37);g.fill();g.strokeStyle='#3fd6e8';g.lineWidth=2;frame(270,H-170,540,74,37);g.stroke();
      type('Open Yours at cardbit.com',540,H-121,34,800,'#e9fdff',500,FONT,'center');
    }
    type('Hosted by Poke-Collect',540,H-30,22,600,'#8fa4ab',600,BODY,'center');
    return canvas;
  }
  function open(ctx, edition, input, wrapper) {
    const cards=input.map(c=>({name:c.name||c.title||'Card',number:c.number||'',set:c.set||c.setName||'',tier:c.tier||c.tierLabel||'',condition:c.condition||'',
      src:c.faceURL||(c.file?ctx.asset(c.file):ctx.artURL(c))}));
    if(!cards.length)return;
    /* SITE F5: feature the best pull first */ let best=0; cards.forEach((c,i)=>{if(rankOf(c)>rankOf(cards[best]))best=i;});
    ctx.modal('<h2>Share This Pull</h2><p class="cb-sub">Choose the Card to Feature in Your Image.</p>'+
      '<div class="cb-share-grid"><div class="cb-poster" data-poster aria-busy="true"></div><div><fieldset class="cb-picks"><legend>Featured Card</legend>'+
      cards.map((c,i)=>'<label><input type="radio" name="share-card" value="'+i+'" '+(i===best?'checked':'')+'><span>'+ctx.esc(c.name)+'</span></label>').join('')+
      '</fieldset><p data-export-note role="status">Preparing the Image…</p><p class="cb-share-reward" data-share-reward role="status" hidden></p><div class="cb-actions"><button type="button" class="cb-primary" data-send hidden>Share Image</button><button type="button" class="cb-secondary" data-save disabled>Save PNG</button><button type="button" class="cb-secondary" data-copy-invite hidden>Copy Invite Link</button></div><p class="cb-share-invite" data-share-invite role="status" hidden></p></div></div>');
    const dialog=ctx.dialog();dialog.classList.add('cb-share-dialog');dialog.setAttribute('aria-label','Share This Pull');
    const stage=dialog.querySelector('[data-poster]'),note=dialog.querySelector('[data-export-note]'),save=dialog.querySelector('[data-save]'),send=dialog.querySelector('[data-send]');
    let index=best,token=0,file=null,pictures=null,ref=null;
    const fetchPictures=()=>Promise.all([Promise.all(cards.map(c=>photo(c.src))),photo(wrapper),photo(ctx.asset('brand-lockup.webp')),photo(ctx.asset('cardbit-latch-cheer.webp'))]);
    async function draw() {
      const id=++token;file=null;save.disabled=true;send.hidden=true;stage.setAttribute('aria-busy','true');
      try{
        const [faces,wrap,logo,latch]=await pictures;
        if(!dialog.isConnected || id!==token)return;
        const canvas=poster({edition,cards,faces,wrap,logo,latch,index,ref});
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
    dialog.addEventListener('change',e=>{if(e.target.name==='share-card'){index=Number(e.target.value);draw();}});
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
        if(out&&!out.already)root.CardbitStore?.state?.().catch?.(()=>{});
      }catch{rewardOpen=true;}
    }
    save.onclick=()=>{if(!file)return;claimReward();const url=URL.createObjectURL(file),a=document.createElement('a');a.href=url;a.download=file.name;dialog.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);};
    send.onclick=async()=>{if(!file)return;try{await navigator.share({files:[file],title:'My Cardbit Pull',...(ref?{text:inviteText()}:{})});claimReward();}catch(e){if(e.name!=='AbortError')note.textContent='Sharing Is Unavailable Here. Use Save PNG.';}};
    /* SITE Dec 7 2026 (Trevor: put a share button on every big pull with the referral link built in): signed-in
       collectors get their invite link on the image, in the share text and behind Copy Invite Link. */
    const copyBtn=dialog.querySelector('[data-copy-invite]'),inviteNote=dialog.querySelector('[data-share-invite]');
    const inviteText=()=>{const c=cards[index],p=(Number(ref.friendPct)||0)+(Number(ref.firstTopupPct)||0);
      return 'I just pulled '+c.name+' on Cardbit! '+(ref.friendPct?'Use code '+ref.code+' for +'+p+'% Bonus Cardbits on your first top-up of $'+fmt(ref.minTopupBits/100)+'+: ':'Use code '+ref.code+' when you join: ')+ref.link;};
    if(signedIn())referral().then(v=>{
      if(!v||!dialog.isConnected)return;ref=v;copyBtn.hidden=false;
      const p=(Number(v.friendPct)||0)+(Number(v.firstTopupPct)||0);
      inviteNote.textContent='Your Invite Code '+v.code+' Is on the Image'+(navigator.share?' and Your Link Is in the Share Text':'')+'. '+(v.friendPct?'Friends Get +'+p+'% on a First Top-Up of $'+fmt(v.minTopupBits/100)+'+, and You Get '+fmt(v.bits)+' Cardbits.':'');
      inviteNote.hidden=false;draw();
    });
    copyBtn.onclick=async()=>{if(!ref)return;try{await navigator.clipboard.writeText(inviteText());inviteNote.textContent='Invite Message Copied. Paste It With Your Image.';}catch{inviteNote.textContent=ref.link;}};
    pictures=fetchPictures();draw();
  }
  let referralAsk=null;
  function referral(){
    referralAsk=referralAsk||fetch('/api/referral',{credentials:'same-origin',headers:{Accept:'application/json'}}).then(r=>r.ok?r.json():null).then(v=>v&&v.on&&v.code?v:null).catch(()=>null);
    return referralAsk.then(v=>{if(!v)referralAsk=null;return v;});
  }
  root.CardbitSharePull=Object.freeze({open});
})(window);

