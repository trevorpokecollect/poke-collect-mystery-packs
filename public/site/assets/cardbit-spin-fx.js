/* Cardbit Daily Spin stage: a themed WebGL2 scene behind the spin reel on /rewards (Trevor, Dec 1 2026: spins should
   match the pack opening's quality, themed to each spin). One fullscreen shader per theme:
     basic  Sprout     moss grove: canopy light shafts, drifting pollen and fireflies
     bronze Ember      forge: rising flames at the floor, heat haze, embers
     silver Frost      polar night: aurora curtains, falling snow, ice glints
     gold   Gold Rush  vault: rotating gold rays, bokeh coins, glitter
     cobalt Dragon     lair: crimson storm clouds, lightning, swirling embers, scale shimmer
     holo   Prism      spectrum: rainbow beams, thin-film caustics, prism sparkles
   The scene is decoration only. It never picks or changes a prize: cardbit-rewards.js lands the reel on the result the
   server already stored and calls energy()/burst() so the scene follows the motion. Without WebGL2 (or after a lost
   context) mount() returns null and the modal keeps its CSS gradient. Reduced motion draws one still frame.
   Exposes window.CardbitSpinFx. */
(() => {
  if (window.CardbitSpinFx) return;
  const THEMES = { basic: 0, bronze: 1, silver: 2, gold: 3, cobalt: 4, holo: 5 };
  const COLORS = {
    basic: ['#4BE07A', '#D4FF6A'], bronze: ['#FF7A3D', '#FFD27A'], silver: ['#8FE3FF', '#E8FBFF'],
    gold: ['#FFC94D', '#FFF0B8'], cobalt: ['#FF4D6D', '#FF9A3D'], holo: ['#B98CFF', '#6AF0FF'],
  };
  const rgb = h => { const n = parseInt(String(h).slice(1), 16) || 0; return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };
  const FRAG = `#version 300 es
precision highp float;
uniform vec2 uRes; uniform float uT; uniform vec2 uC; uniform float uBand; uniform int uTheme;
uniform vec3 uA; uniform vec3 uB2; uniform float uE; uniform float uDist; uniform vec2 uBurst; uniform float uWin; uniform float uTen; uniform float uFlash;
out vec4 o;
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float n2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float v=0.,a=.5;mat2 m=mat2(1.6,1.2,-1.2,1.6);for(int i=0;i<5;i++){v+=a*n2(p);p=m*p;a*=.5;}return v;}
float fbm3(vec2 p){float v=0.,a=.5;mat2 m=mat2(1.6,1.2,-1.2,1.6);for(int i=0;i<3;i++){v+=a*n2(p);p=m*p;a*=.5;}return v;}
vec3 hue(float h){return clamp(abs(mod(h*6.+vec3(0,4,2),6.)-3.)-1.,0.,1.);}
// Soft particles on a jittered grid. Returns glow; id hash in hs. vel is the drift direction, wob adds sway.
float motes(vec2 p,float sc,vec2 vel,float dens,float sz,float wob,float seed,out float hs){
  vec2 q=p*sc-vel*uT+seed*17.3; vec2 id=floor(q), f=fract(q); float acc=0.; hs=0.;
  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){
    vec2 c=id+vec2(i,j); float h=h21(c+seed);
    if(h>dens) continue;
    vec2 off=vec2(h21(c*1.7+3.1+seed),h21(c*2.3+7.9+seed));
    off+=wob*vec2(sin(uT*(.6+h*.9)+h*40.),cos(uT*(.5+h*.7)+h*23.))*.35;
    vec2 d=f-vec2(i,j)-off; float r=length(d);
    float s=sz*(.45+.55*h21(c+11.+seed)); float px=fwidth(q.x)*1.4; float rr=max(s,px);
    float g=exp(-r*r/(rr*rr)*2.2)*min(1.,s*s/(rr*rr)*1.5)+exp(-r/(rr*2.6))*.18;
    if(g>acc){acc=g;hs=h21(c+29.+seed);}
  }
  return acc;
}
// Four-point star glints that twinkle in and out.
float glints(vec2 p,float sc,float dens,float seed,vec2 vel){
  vec2 q=p*sc-vel*uT+seed; vec2 id=floor(q), f=fract(q); float h=h21(id+seed*3.1);
  if(h>dens) return 0.;
  vec2 d=f-vec2(.2+.6*h21(id+5.),.2+.6*h21(id+9.)); float px=fwidth(q.x);
  float tw=pow(max(0.,sin(uT*(1.1+h*2.)+h*60.)),6.);
  float w=max(px*1.2,.012);
  float cross_=exp(-abs(d.x)/w)*exp(-abs(d.y)*9.)+exp(-abs(d.y)/w)*exp(-abs(d.x)*9.);
  return (cross_*.9+exp(-length(d)/(w*2.5))*.8)*tw;
}
vec3 sprout(vec2 p,vec2 uv){
  vec3 col=mix(vec3(.01,.04,.03),vec3(.02,.09,.06),uv.y);
  float t=uT*.05;
  float canopy=fbm(vec2(p.x*1.4+t,p.y*1.1-t*.5)+fbm3(p*2.+t)*1.4);
  col+=uA*.32*smoothstep(.35,.95,canopy)*smoothstep(-.4,.7,p.y);
  // light shafts slanting down from the canopy
  float sx=p.x+p.y*.35; float shaft=smoothstep(.5,.95,n2(vec2(sx*4.,t*1.5)))*smoothstep(-.7,.7,p.y);
  col+=mix(uA,uB2,.5)*shaft*.3*(.7+uE*.6);
  col+=vec3(.05,.14,.08)*smoothstep(.1,-.6,p.y)*fbm3(vec2(p.x*3.,uT*.1));
  float hs; float m=motes(p,7.,vec2(.05,.18)*(1.+uE*3.),.32,.07,1.,1.,hs);
  col+=mix(uA,uB2,hs)*m*1.3;
  float f=motes(p,3.2,vec2(.02,.06)*(1.+uE*2.),.18,.05,1.6,7.,hs);
  col+=uB2*f*(1.4+1.2*sin(uT*2.+hs*50.))*.9;
  return col;
}
vec3 ember(vec2 p,vec2 uv){
  vec3 col=mix(vec3(.05,.012,.01),vec3(.012,.008,.012),uv.y);
  float sp=1.+uE*2.5;
  vec2 hp=p+vec2(fbm3(vec2(p.x*3.,p.y*3.-uT*.8*sp))-.5,0.)*.06; // heat haze
  float fl=fbm(vec2(hp.x*2.2,hp.y*2.-uT*.55*sp)); float base=smoothstep(.15,-.75,hp.y);
  float flame=smoothstep(.35,.95,fl*1.15+base*.8-(hp.y+.7)*.5)*base;
  col+=mix(vec3(.9,.12,.03),uB2,smoothstep(.55,1.,fl*base*1.6))*flame*1.6;
  col+=uA*.35*smoothstep(-.1,-.8,p.y);
  col+=vec3(.12,.06,.06)*smoothstep(.0,.9,p.y)*fbm3(vec2(p.x*2.,p.y*1.5-uT*.1)); // smoke
  float hs; float e=motes(p,9.,vec2(-.04,.32)*sp,.28,.05,1.4,3.,hs);
  col+=mix(uA,uB2,hs)*e*(1.3+.8*sin(uT*8.+hs*90.));
  float e2=motes(p,4.,vec2(.02,.18)*sp,.12,.04,1.,9.,hs);
  col+=uB2*e2*1.4;
  return col;
}
vec3 frost(vec2 p,vec2 uv){
  vec3 col=mix(vec3(.01,.02,.05),vec3(.02,.05,.1),uv.y);
  float t=uT*.06*(1.+uE*1.5);
  for(int k=0;k<3;k++){
    float fk=float(k);
    float y0=.18+fk*.12+.1*(fbm3(vec2(p.x*.8+t+fk*3.,fk))-.5);
    float dy=p.y-y0; float curtain=dy<0.?smoothstep(-.32,0.,dy)*smoothstep(-.32,-.05,dy)*1.2:exp(-dy*7.);
    float rays=.55+.45*n2(vec2(p.x*14.+fbm3(vec2(p.x*2.,t*2.))*6.,t*3.+fk));
    vec3 ac=mix(uA,vec3(.35,1.,.75),.35+.3*sin(fk*2.+p.x*1.5+t*2.));
    col+=ac*curtain*rays*(.55-fk*.13)*(1.+uE*.5);
    col+=ac*exp(-pow((p.y-(y0+.12))/.18,2.))*.05*rays;
  }
  float hs; float s1=motes(p,14.,vec2(.05,.22)*-1.*(1.+uE*2.),.35,.05,1.,2.,hs);
  float s2=motes(p,7.,vec2(.08,.35)*-1.*(1.+uE*2.),.22,.06,1.3,5.,hs);
  col+=uB2*(s1*.55+s2*.85);
  col+=uB2*glints(p,10.,.12,4.,vec2(0.))*smoothstep(.1,-.5,p.y)*1.2;
  vec2 cq=abs(uv-.5); float edge=smoothstep(.28,.62,max(cq.x*1.15,cq.y));
  col+=vec3(.55,.85,1.)*edge*smoothstep(.45,.9,fbm(uv*9.))*.18; // frost creeping in from the corners
  return col;
}
vec3 gold(vec2 p,vec2 uv){
  vec3 col=mix(vec3(.04,.025,.01),vec3(.02,.015,.01),uv.y);
  float a=atan(p.y,p.x), r=length(p);
  float rot=uT*.05*(1.+uE*3.);
  float rays=pow(.5+.5*sin(a*14.+rot*6.),5.)*.6+pow(.5+.5*sin(a*9.-rot*4.+1.),8.)*.5;
  col+=uA*rays*exp(-r*1.6)*(.45+uE*.5);
  col+=mix(uA,vec3(1.,.55,.15),.4)*exp(-r*2.4)*.4;
  float hs; float b=motes(p,2.6,vec2(.02,.03)*(1.+uE*3.),.22,.22,1.,6.,hs);
  col+=mix(uA,uB2,hs)*b*.22*(.6+.4*sin(uT*.8+hs*30.));
  col+=uB2*glints(p,16.,.18,2.,vec2(.0,.03))*1.4;
  col+=uB2*glints(p,9.,.12,8.,vec2(-.02,.05))*1.2;
  float d2=motes(p,12.,vec2(.03,.1)*(1.+uE*3.),.25,.03,1.,4.,hs);
  col+=uA*d2*1.1;
  col+=uA*.12*smoothstep(-.25,-.7,p.y)*(.6+.4*fbm3(vec2(p.x*4.,uT*.2)));
  return col;
}
vec3 dragon(vec2 p,vec2 uv){
  vec3 col=vec3(.02,.006,.012);
  float t=uT*.07*(1.+uE*2.);
  vec2 q=vec2(fbm(p*1.3+vec2(t,-t*.4)),fbm(p*1.3+vec2(-t*.6,t)+4.2));
  float cl=fbm(p*1.6+q*1.8+vec2(t*.3,0.));
  vec3 cloud=mix(vec3(.05,.01,.03),uA*.55,smoothstep(.4,.95,cl));
  cloud+=uB2*.25*pow(smoothstep(.6,1.,cl*q.y*1.6),2.);
  col+=cloud*(.7+.3*smoothstep(-.7,.4,p.y));
  // lightning: one strike every few seconds, lighting the clouds and drawing a forked bolt
  float per=3.6, k=floor(uT/per), ph=fract(uT/per)*per;
  float fl=exp(-ph*7.)*step(ph,.6)+exp(-max(0.,ph-.12)*10.)*step(.12,ph)*.7;
  float bx=(h21(vec2(k,3.))-.5)*1.6;
  col+=mix(uA,vec3(1.,.8,.9),.5)*fl*smoothstep(.9,.3,abs(p.x-bx))*cl*.9;
  if(fl>.02){
    float yy=p.y; float jag=(fbm3(vec2(yy*7.,k*13.))-.5)*.35+(n2(vec2(yy*30.,k))-.5)*.05;
    float d=abs(p.x-bx-jag-(yy-.6)*.1)*step(-.1,yy);
    col+=vec3(1.,.85,.95)*fl*(exp(-d*400.)*1.2+exp(-d*40.)*.25);
  }
  float hs; float e=motes(p,8.,vec2(-.25,.12)*(1.+uE*2.5),.22,.05,1.6,5.,hs);
  col+=mix(uA,uB2,hs)*e*1.3;
  // scale shimmer at the edges
  vec2 sp=uv*vec2(uRes.x/uRes.y,1.)*14.; vec2 sc=vec2(sp.x+.5*mod(floor(sp.y),2.),sp.y); vec2 sf=fract(sc)-vec2(.5,0.);
  float scale=smoothstep(.06,.0,abs(length(sf)-.55));
  vec2 cq=abs(uv-.5); float edge=smoothstep(.36,.62,max(cq.x,cq.y*1.2));
  col+=uA*scale*edge*(.3*pow(.5+.5*sin(uv.x*5.-uT*1.1+uv.y*3.),14.));
  return col;
}
vec3 prism(vec2 p,vec2 uv){
  vec3 col=mix(vec3(.03,.015,.06),vec3(.015,.02,.05),uv.y);
  float a=atan(p.y,p.x), r=length(p);
  float rot=uT*.04*(1.+uE*3.);
  float beams=pow(.5+.5*sin(a*7.+rot*5.),6.)*.7+pow(.5+.5*sin(a*11.-rot*3.+2.),10.)*.4;
  col+=mix(hue(fract(a/6.2832+rot*.5+r*.25)),vec3(1),.25)*beams*exp(-r*1.6)*(.4+uE*.5);
  float film=fbm(p*2.2+vec2(uT*.03,-uT*.02)+fbm3(p*3.-uT*.05));
  vec3 iri=hue(fract(film*2.4+uT*.02));
  col+=iri*.13*smoothstep(.4,.9,film)*(1.+uE*.5);
  float hs; float m=motes(p,6.,vec2(.03,.08)*(1.+uE*3.),.22,.06,1.,3.,hs);
  col+=hue(hs)*m*1.2;
  col+=vec3(1.)*glints(p,13.,.14,6.,vec2(0.,.02))*1.1;
  return col;
}
void main(){
  vec2 uv=gl_FragCoord.xy/uRes; vec2 p=(gl_FragCoord.xy-uC)/uRes.y;
  vec3 col;
  if(uTheme==0) col=sprout(p,uv); else if(uTheme==1) col=ember(p,uv); else if(uTheme==2) col=frost(p,uv);
  else if(uTheme==3) col=gold(p,uv); else if(uTheme==4) col=dragon(p,uv); else col=prism(p,uv);
  // Dec 7 2026 overhaul: depth and speed. Parallax star-dust that rushes outward (warp) with reel speed, a light
  // column behind the pointer, an anamorphic flare along the reel and a glowing floor under it.
  {
    float r=length(p), a=atan(p.y,p.x);
    float lanes=220.; float li=floor((a+3.1416)/6.2832*lanes); float hl=h21(vec2(li,9.));
    float spd=.25+uE*2.6; float ph=fract(hl*7.3+uT*.06*spd*(.6+hl));
    float rr=mix(.05,1.6,ph); float len=.02+uE*.22*(.4+hl);
    float seg=smoothstep(rr-len,rr,r)*smoothstep(rr+.004,rr,r)*step(.55,hl);
    float lw=fract((a+3.1416)/6.2832*lanes)-.5; seg*=exp(-lw*lw*60.);
    col+=mix(uA,uB2,hl)*seg*(.12+uE*.9)*smoothstep(.05,.3,r);
    float beam=exp(-abs(p.x)*(26.-uE*10.))*smoothstep(.95,0.,abs(p.y));
    col+=mix(uA,uB2,.6)*beam*(.10+uE*.25+uTen*.35);
  }
  // reel speed streaks: lines racing left behind the reel band while it spins
  float band=uBand/uRes.y; float inBand=smoothstep(band*.75,band*.45,abs(p.y));
  if(uE>.01){
    float lane=floor(p.y*150.); float hl=h21(vec2(lane,4.));
    float x=fract(p.x*.6+uDist*(.5+hl)+hl*13.);
    float st=smoothstep(0.,.02,x)*smoothstep(.35,.02,x)*step(.62,hl);
    col+=mix(uA,uB2,hl)*st*inBand*uE*.5;
  }
  col+=uA*inBand*.05*(1.+uE*2.);
  float flare=exp(-abs(p.y)*55.)*exp(-abs(p.x)*1.4); col+=mix(uB2,vec3(1),.3)*flare*(.08+uE*.35+uTen*.25);
  float fl=p.y+band*.62; col+=uA*exp(-fl*fl*90.)*exp(-p.x*p.x*1.8)*smoothstep(.0,-.05,fl+.03)*(.18+uE*.25);
  // land burst: chromatic shockwave, flash and rays from the winning tile
  if(uBurst.y>0.){
    float bt=uBurst.x, s=uBurst.y, r=length(p);
    float R=bt*(1.1+uWin*.5), w=.012+bt*.03;
    float wd=r-R;
    vec3 ring=vec3(exp(-pow((wd-w)/w,2.)),exp(-pow(wd/w,2.)),exp(-pow((wd+w)/w,2.)));
    float fade=exp(-bt*2.2)*s;
    col+=(uA*.7+.3)*ring*fade*1.4;
    if(uWin>.5){ float R2=bt*.7; float w2=.01+bt*.02; col+=uB2*exp(-pow((r-R2)/w2,2.))*fade; }
    col+=mix(uA,vec3(1),.4)*exp(-r*(5.-uWin*2.))*exp(-bt*3.)*s*(1.+uWin);
    float a=atan(p.y,p.x);
    col+=uB2*pow(.5+.5*sin(a*18.+bt*2.),24.)*exp(-r*2.)*exp(-bt*1.6)*s*(.5+uWin*.8);
  }
  // keep the reel and copy readable: gentle vignette that tightens (with a heartbeat pulse) over the slow finish
  float hb=uTen*(.5+.5*pow(max(0.,sin(uT*7.)),8.));
  col*=mix(1.,.55-uTen*.3,smoothstep(.55-uTen*.25,1.2-uTen*.3,length((uv-.5)*vec2(1.2,1.))));
  col+=mix(uA,uB2,.5)*hb*.06*exp(-length(p)*2.);
  col+=mix(uB2,vec3(1),.35)*uFlash*(.12+.5*exp(-length(p)*3.));
  col=1.-exp(-col*1.1);
  o=vec4(col,1.);
}`;
  const VERT = `#version 300 es
in vec2 a; void main(){ gl_Position=vec4(a,0,1); }`;
  const U = ['uRes', 'uT', 'uC', 'uBand', 'uTheme', 'uA', 'uB2', 'uE', 'uDist', 'uBurst', 'uWin', 'uTen', 'uFlash'];

  function mount(canvas, opts = {}) {
    let gl = null;
    try { gl = canvas.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: false, powerPreference: 'low-power' }); } catch { /* no WebGL2 */ }
    if (!gl) return null;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null; };
    const vs = sh(gl.VERTEX_SHADER, VERT), fs = sh(gl.FRAGMENT_SHADER, FRAG); if (!vs || !fs) return null;
    const pr = gl.createProgram(); gl.attachShader(pr, vs); gl.attachShader(pr, fs); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return null;
    gl.useProgram(pr); const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(pr, 'a'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const u = {}; for (const k of U) u[k] = gl.getUniformLocation(pr, k);

    const reduced = () => !!opts.reduced || matchMedia('(prefers-reduced-motion: reduce)').matches;
    const st = { theme: 'basic', ten: 0, tenT: 0, flashAt: -1, flashS: 1, energy: 0, eTarget: 0, dist: 0, burstAt: -1, burstS: 0, win: 0, time: 0, last: 0, raf: 0, ok: true, quality: 1, slow: 0 };
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); st.ok = false; stop(); canvas.hidden = true; opts.onLost?.(); });

    function size() {
      const r = canvas.getBoundingClientRect(); const W = Math.max(2, r.width), H = Math.max(2, r.height);
      // Near full resolution (Trevor wants crisp GPU effects); a quality governor steps down on slow devices.
      const scale = Math.min(1, 1700 / Math.max(W, H)) * Math.min(1.5, window.devicePixelRatio || 1) * st.quality;
      const w = Math.round(W * scale), h = Math.round(H * scale);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      gl.viewport(0, 0, w, h);
      return { W, H, w, h, r };
    }
    function draw(now) {
      if (!st.ok) return;
      const dt = Math.max(0, Math.min(64, now - (st.last || now))); st.last = now;
      if (dt > 0 && dt < 250) { if (dt > 34) st.slow++; else if (st.slow > 0) st.slow--; if (st.slow > 40 && st.quality > .45) { st.quality *= .8; st.slow = 0; } }
      const still = reduced();
      st.energy += (st.eTarget - st.energy) * (1 - Math.pow(.9, dt / 16));
      if (!still) st.time += dt / 1000 * (1 + st.energy * .8);
      const { w, h, r } = size();
      const k = w / r.width;
      const a = opts.anchor?.(); // the reel: its centre anchors the burst and the speed band
      const cx = a ? (a.left + a.width / 2 - r.left) * k : w / 2, cy = a ? h - (a.top + a.height / 2 - r.top) * k : h * .55;
      const bt = st.burstAt < 0 || still ? -1 : (now - st.burstAt) / 1000;
      if (bt > 4) st.burstAt = -1;
      gl.uniform2f(u.uRes, w, h); gl.uniform1f(u.uT, 30 + st.time); gl.uniform2f(u.uC, cx, cy); gl.uniform1f(u.uBand, (a ? a.height : 220) * k);
      gl.uniform1i(u.uTheme, THEMES[st.theme] ?? 0);
      const [c1, c2] = COLORS[st.theme] || COLORS.basic; gl.uniform3fv(u.uA, rgb(c1)); gl.uniform3fv(u.uB2, rgb(c2));
      gl.uniform1f(u.uE, still ? 0 : st.energy); gl.uniform1f(u.uDist, st.dist);
      gl.uniform2f(u.uBurst, Math.max(0, bt), bt >= 0 ? st.burstS : 0); gl.uniform1f(u.uWin, st.win);
      st.ten += (st.tenT - st.ten) * (1 - Math.pow(.92, dt / 16)); gl.uniform1f(u.uTen, still ? 0 : st.ten);
      const ft = st.flashAt < 0 || still ? 1e9 : (now - st.flashAt) / 1000; gl.uniform1f(u.uFlash, ft < 1 ? Math.exp(-ft * 9) * (st.win ? 1 : .6) * st.flashS : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    function loop(now) { draw(now); st.raf = reduced() ? 0 : requestAnimationFrame(loop); }
    function start() { if (!st.ok) return; cancelAnimationFrame(st.raf); st.last = 0; st.raf = requestAnimationFrame(loop); }
    function stop() { cancelAnimationFrame(st.raf); st.raf = 0; }
    const redrawStill = () => { if (reduced() && st.ok) requestAnimationFrame(draw); };
    addEventListener('resize', redrawStill);
    return {
      theme(id) { st.theme = THEMES[id] != null ? id : 'basic'; st.burstAt = -1; st.flashAt = -1; st.energy = st.eTarget = 0; st.ten = st.tenT = 0; redrawStill(); },
      /** 0..1 tension over the slow final stretch: tighter vignette, heartbeat glow, brighter pointer beam. */
      tension(v) { st.tenT = Math.max(0, Math.min(1, v)); },
      /** v: 0..1 reel speed. d: reel distance travelled (px / 1000), scrolls the speed streaks with the reel. */
      motion(v, d) { st.eTarget = Math.max(0, Math.min(1, v)); if (d != null) st.dist = d; },
      /** One land burst. big: a card prize gets the larger double ring. */
      burst(big, soft) { st.burstAt = st.flashAt = performance.now(); st.burstS = soft ? .55 : 1; st.flashS = soft ? .35 : 1; st.win = big ? 1 : 0; st.tenT = 0; },
      start, stop,
      get ok() { return st.ok; },
    };
  }
  window.CardbitSpinFx = { mount, colors: COLORS };
})();
