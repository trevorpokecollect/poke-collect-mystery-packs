/* Cardbit stage graphics: GPU (WebGL2) background, floor-camera platform and reveal effects for the Signal Decode
   stage in cardbit-site-decode.js. Two small shared offscreen canvases render at reduced resolution and are drawn into
   the stage's 2D canvas, so timing, sound, outcomes, the card and the results screen are unchanged. If WebGL2 is
   missing, a shader fails or the context is lost, each call returns false and the decode stage falls back to its 2D
   drawing. Reduced motion freezes the animation. Loaded before cardbit-site-decode.js; exposes window.CardbitStage. */
(() => {
  if (window.CardbitStage) return;
  const rgb = h => { const n = parseInt(String(h).slice(1), 16) || 0; return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };
  const HEAD = `#version 300 es
precision highp float;
uniform vec2 uRes; uniform float uTime; uniform vec2 uC; uniform vec3 uMood; uniform float uE; uniform float uB; uniform float uFloor; uniform float uPlat; uniform float uSoft;
out vec4 o;
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float n2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float v=0.,a=.5;mat2 m=mat2(1.6,1.2,-1.2,1.6);for(int i=0;i<5;i++){v+=a*n2(p);p=m*p;a*=.5;}return v;}
vec3 aces(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
const vec3 COBALT=vec3(.251,.341,.961), CYAN=vec3(.271,.89,.925), VIOLET=vec3(.48,.3,1.), NAVY=vec3(.09,.13,.23), APRICOT=vec3(1.,.714,.361);
`;
  const FRAG = {
    /* A. Nebula Vault: domain-warped volumetric nebula, star field, god rays streaming from behind the pack. */
    nebula: `
vec3 TINT;
// nebula gas density + colour at p (no rays); shared by the sky and the floor reflection
vec3 gas(vec2 p,float t,out float d,out vec2 r){
  vec2 q=vec2(fbm(p*1.6+t),fbm(p*1.6-t+3.1));
  r=vec2(fbm(p*2.2+q*1.8+vec2(1.7,9.2)+t*.6),fbm(p*2.2+q*1.8+vec2(8.3,2.8)-t*.4));
  d=fbm(p*1.8+r*2.2);
  vec3 col=mix(NAVY*.25,TINT*.9,smoothstep(.25,.95,d));
  col=mix(col,VIOLET*.8,smoothstep(.55,1.,r.x)*.45);
  col+=CYAN*.9*pow(smoothstep(.5,1.,d*r.y*1.7),2.);
  col+=APRICOT*.25*pow(smoothstep(.62,1.,r.x*d*1.5),3.);
  return col*(.55+.45*smoothstep(1.2,.0,length(p)));
}
// scattered star field: 3 parallax layers, random placement/size/colour, very slow drift, soft twinkle, rare shooting star.
// Sparse and anti-aliased over at least ~1.6 screen pixels, so drifting stars glide instead of shimmering like static.
vec3 starField(vec2 p){
  vec3 acc=vec3(0.);
  for(int L=0;L<3;L++){
    float fl=float(L), sc=34.+fl*26.;
    vec2 q=(p+vec2(.9,.25)*uTime*(.0008+fl*.0006))*sc+fl*37.1;
    vec2 id=floor(q), f=fract(q);
    float h=h21(id+fl*19.3);
    if(h>.9){
      vec2 o=.25+.5*vec2(h21(id+3.7+fl),h21(id+9.1-fl));
      float h2=h21(id*1.37+11.3), h3=h21(id+5.9);
      float sz=mix(.03,.11,pow(h2,4.))*(1.-fl*.15);
      float px=fwidth(q.x)*1.6, rad=max(sz,px);
      float dd=length(f-o);
      float k=dd/rad, core=exp(-k*k*3.)*(1.-smoothstep(.7,1.,k))*min(1.,(sz*sz)/(rad*rad)*1.6);
      float halo=step(.85,h2)*exp(-dd/(rad*1.4))*(1.-smoothstep(.12,.24,dd))*.22;
      float tw=.85+.15*sin(uTime*(.35+h3*.6)+h*61.);
      vec3 c=h3<.18?vec3(1.,.82,.66):(h3>.7?vec3(.68,.82,1.):vec3(.92,.96,1.));
      acc+=c*(.7+1.2*pow(h2,2.))*(1.-fl*.2)*tw*(core+halo);
    }
  }
  float sp=floor(uTime/7.), ph=fract(uTime/7.)/.11;
  if(ph<1.){
    vec2 a=vec2(h21(vec2(sp,1.))*1.4-.7,.18+h21(vec2(sp,2.))*.25);
    vec2 dv=normalize(vec2(h21(vec2(sp,3.))>.5?1.:-1.,-.5));
    vec2 hd=a+dv*ph*.55, pa=p-hd;
    float al=dot(pa,-dv), pr=length(pa+dv*al), w=fwidth(p.x)*1.2;
    acc+=vec3(.85,.95,1.)*step(0.,al)*(1.-clamp(al/.16,0.,1.))*smoothstep(w,0.,pr)*sin(ph*3.1416)*1.1;
  }
  return acc;
}
void main(){
  vec2 uv=gl_FragCoord.xy/uRes; vec2 p=(gl_FragCoord.xy-uC*uRes)/uRes.y; float t=uTime*.03;
  TINT=mix(COBALT,uMood,.35+uE*.45);
  float sf=1.-uSoft; // 1 = full opening floor, 0 = soft banner floor
  float asp=uRes.x/uRes.y, hz=uFloor; vec2 hzp=vec2(0.,(hz-uC.y)*uRes.y/uRes.y); // horizon in p space
  float d; vec2 r; vec3 col;
  if(uv.y>=hz){
    col=gas(p,t,d,r);
    vec2 dir=-p/24.; vec2 s=p; float acc=0.;
    for(int i=0;i<24;i++){ s+=dir; acc+=smoothstep(.45,.9,fbm(s*1.8+r*2.2))*(1.-float(i)/24.); }
    col+=mix(TINT,vec3(1),.2)*acc/12.*(.3+uE*.3)*exp(-length(p)*1.2)*1.1;
    col+=starField(p)*smoothstep(.12,.55,length(p));
    // haze settling on the horizon
  } else {
    // ---- digital floor: a dark glass plane, grid lines, travelling data, pulse rings, nebula reflection ----
    float dep=hz-uv.y; float z=.32/(dep+.004); float wx=(uv.x-uC.x)*asp*z;
    // glassy reflection of the nebula, stronger toward the horizon (fresnel), rippled slightly
    vec2 rp=vec2(p.x+sin(z*3.+uTime*.5)*.004, 2.*hzp.y-p.y); float rd; vec2 rr; vec3 refl=gas(rp,t,rd,rr);
    float fres=mix(.2,.26,exp(-dep*7.));
    col=NAVY*.10+refl*fres;
    // uSoft (home banners, Trevor Dec 1): a quieter floor. Dimmer glass, faint grid only around the scene, no packets or rings.
    col=mix(col,NAVY*.04+refl*mix(.09,.2,exp(-dep*6.)),uSoft);
    // grid (anti-aliased with screen-space derivatives)
    vec2 gp=vec2(wx*2.4,z*2.4+uTime*.45);
    vec2 fw=fwidth(gp); vec2 gl=abs(fract(gp-.5)-.5)/max(fw,1e-4);
    float line=1.-clamp(min(gl.x,gl.y),0.,1.);
    vec2 gm=gp/4.; vec2 fwm=fwidth(gm); vec2 glm=abs(fract(gm-.5)-.5)/max(fwm,1e-4);
    float major=1.-clamp(min(glm.x,glm.y)*.7,0.,1.);
    float glow=exp(-min(gl.x,gl.y)*.35);
    float fog=exp(-z*.09)*smoothstep(.0,.004,dep);           // dissolve into the nebula at the horizon
    float side=exp(-pow(abs(wx)*.13,2.));                       // fade off at the far left/right
    float aaFar=clamp(1.-max(fw.x,fw.y)*.9,0.,1.);              // thin out where lines get denser than pixels
    vec3 lc=mix(CYAN,TINT,.3+uE*.5);
    float node=exp(-length(abs(fract(gp-.5)-.5)/max(fw,1e-4))*.45);
    float nearF=mix(.4,1.,exp(-dep*2.5));
    float zp=.32/max(hz-uPlat,.01); float fd=length(vec2(wx,z-zp));
    float focus=mix(1.,(.25+.75*exp(-fd*fd*.02))*smoothstep(.0,.06,dep),uSoft); // soft mode: the grid only shows near the scene and fades out around it
    vec4 gw=mix(vec4(.34,.4,.06,.55),vec4(.1,.16,.04,.1),uSoft);
    col+=lc*(line*gw.x+major*gw.y+glow*gw.z+node*gw.w)*fog*side*aaFar*nearF*focus;
    col+=lc*mix(.16,.05,uSoft)*(1.-aaFar)*fog*side*focus; // filtered average of the grid where lines get finer than a pixel
    // data packets running toward you along some grid columns
    float cx=floor(gp.x+.5); float hsh=h21(vec2(cx,7.3));
    float onCol=smoothstep(1.2,0.,abs(gp.x-cx)/max(fw.x,1e-4));
    float pk=fract(gp.y*.06-uTime*(.25+hsh*.5)*(1.+uE*2.)+hsh*13.); float packet=smoothstep(.0,.015,pk)*smoothstep(.06,.015,pk)*step(.72,hsh);
    col+=mix(vec3(1),lc,.4)*packet*onCol*fog*side*1.4*smoothstep(.02,.08,dep)*sf;
    // pulse rings spreading out from the platform across the floor
    float fdw=fwidth(fd); float ring=fract(fd*.9-uTime*(.12+uE*.9)); float rw=max(.05,fdw*1.5*.9);
    float rings=smoothstep(.0,rw,ring)*smoothstep(rw*2.5,rw,ring)*exp(-fd*.45)*smoothstep(.55,1.1,fd);
    col+=lc*rings*(.03+uE*.2+uB*.4)*fog*sf;
    // pool of light under the pack + horizon edge
    col+=TINT*mix(.05+uE*.08,.035+uE*.04,uSoft)*exp(-fd*fd*mix(4.,1.5,uSoft)); // faint pool of light around the platform, on the floor plane
    float sd; vec2 sr; vec3 sky=gas(p,t,sd,sr);
    col=mix(sky,col,smoothstep(.0,mix(.16,.34,uSoft),dep)); // no horizon line: the far floor dissolves into the nebula
  }
  col+=TINT*(.1+uE*.14)*exp(-dot(p,p)*5.);
  col+=uB*TINT*.3*exp(-dot(p,p)*1.5);
  // readability scrim: keep the band around the platform (tier, Cardbits, card name, Signal Lock) dark (Trevor, Nov 30)
  col*=1.-.55*sf*exp(-pow((uv.y-uPlat+.015)/.085,2.))*exp(-pow((uv.x-uC.x)*asp/.42,2.));
  col*=1.-.55*pow(length(uv-.5)*1.25,2.2);
  o=vec4(aces(col*(1.4-uE*.3)),1);
}`,
  };
  const FX_FRAG = `#version 300 es
precision highp float;
uniform vec2 uRes; uniform float uPx; uniform float uH; uniform float uT;
uniform vec2 uC;
uniform vec4 uCore; uniform vec3 uCoreCol;             // a, r, -, -
uniform vec4 uRing; uniform vec4 uRing2;               // a, R, lw, shatter | seek, seekOn, -, -
uniform vec3 uSeg[5]; uniform float uSegG[5];
uniform vec4 uBeam; uniform vec3 uBeamCol;             // amount, len, -, -
uniform vec4 uWave[6]; uniform vec3 uWaveCol[6];       // x, y, r, a
uniform vec4 uScan; uniform vec2 uScanW;               // on, y, bw, bh | x0, x1
uniform vec4 uRast; uniform vec4 uRastR; uniform vec3 uRastCol;  // on, lineY, -, - | x, y, w, h
out vec4 o;
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float n2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<4;i++){v+=a*n2(p);p=p*2.03+vec2(1.7,9.2);a*=.5;}return v;}
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
void main(){
  vec2 P=vec2(gl_FragCoord.x*uPx, uH-gl_FragCoord.y*uPx);   // canvas pixels, y down
  vec3 col=vec3(0); vec2 D=P-uC; float dist=length(D); float ang=atan(D.y,D.x);
  // ---------- Legendary rays: volumetric, rotating, uneven ----------
  if(uBeam.x>0.){
    float rt=uT*.25; float a=ang-rt;
    float s1=pow(.5+.5*cos(a*14.),22.), s2=pow(.5+.5*cos(a*9.+1.3+uT*.1),40.)*.6, s3=pow(.5+.5*cos(a*23.-.7),60.)*.35;
    float vol=.55+.45*fbm(vec2(a*6.,dist*.006-uT*1.2));
    float fall=exp(-dist/uBeam.y*1.6);
    col+=uBeamCol*(s1+s2+s3)*vol*fall*uBeam.x*1.0 + mix(uBeamCol,vec3(1),.35)*exp(-dist/(uBeam.y*.1))*uBeam.x*.45;
  }
  // ---------- plasma core ----------
  if(uCore.x>0.){
    float r=uCore.y*(1.+.06*sin(uT*9.)); float d=dist/max(r,1.);
    vec3 cc=uCoreCol;
    float aa=uPx*1.5/max(r,1.);                       // about 1.5 screen pixels, in core radii
    if(d<1.+aa){ float z=sqrt(max(0.,1.-d*d)); vec2 q=D/max(r,1.)/(z+.6); q=rot(uT*.6)*q;
      // the noise squeezes toward the rim; fade its detail there so small cores (home banners) don't speckle
      float detail=smoothstep(0.,.45,z), tb=fbm(q*2.6+uT*1.3)*.7+mix(.5,fbm(q*5.3-uT*2.),detail)*.3; tb=mix(.5,tb,.35+.65*detail);
      vec3 orb=mix(cc,vec3(1),pow(z,2.5)*.5)*(.45+.7*tb); orb+=cc*pow(1.-z,2.)*1.6;
      col+=orb*uCore.x*smoothstep(1.+aa,1.-aa,d); }
    col+=cc*exp(-max(d-1.,0.)*2.)*.3*uCore.x*step(1.,d) + mix(cc,vec3(1),.3)*exp(-d*d*.9)*.15*uCore.x;
    // anamorphic flare
    col+=mix(cc,vec3(.75,.9,1.),.4)*exp(-abs(D.y)/(r*.07+1.))*exp(-abs(D.x)/(r*5.))*.5*uCore.x;
    // three orbit rings
    for(int i=0;i<3;i++){ float fi=float(i); float ra=r*(1.5+fi*.35); float sg=(i==1)?-1.:1.;
      vec2 e=rot(-(uT*2.*sg*(1.+fi*.4)+fi))*D; float ell=length(vec2(e.x,e.y/.42)); float th=atan(e.y/.42,e.x);
      float am=mod(th+3.1416,6.2832)/6.2832; float arc=.55+.45*pow(.5+.5*cos(am*6.2832),2.); // full loops (Trevor, Nov 30), a brighter stretch shows the spin
      float ln=exp(-pow((ell-ra)/1.4,2.)); float gl=exp(-abs(ell-ra)/(r*.25));
      col+=(mix(cc,vec3(1),.5)*ln+cc*gl*.35)*arc*uCore.x*.9; }
  }
  // ---------- signal ring ----------
  if(uRing.x>0.){
    float R=uRing.y, lw=uRing.z, sh=uRing.w; vec3 rc=vec3(0);
    // tick marks
    float tr=dist-(R+lw*1.1); float ta=ang-uT*.15; float tk=abs(fract(ta/6.2832*72.)-.5)*2.; float major=step(.5,fract(floor(ta/6.2832*72.+.5)/6.));
    float tlen=mix(lw*.9,lw*.4,major); float tickm=step(0.,tr)*step(tr,tlen)*smoothstep(1.2,.0,tk*dist*6.2832/72.*.5);
    rc+=vec3(.27,.89,.93)*.4*tickm;
    for(int k=0;k<5;k++){
      float fk=float(k); float mid=-1.5708+fk*1.2566+.6283; vec2 off=vec2(cos(mid),sin(mid))*sh*R*.8;
      vec2 q=rot(mid)*(D-off); float th=atan(q.y,q.x); float half_=.6283-.07;
      float cl=clamp(th,-half_,half_); vec2 pt=R*vec2(cos(cl),sin(cl)); float sd=length(q-pt)-lw*.5;
      float g=uSegG[k]; vec3 c=uSeg[k];
      float core=smoothstep(1.,-1.,sd); float hot=smoothstep(1.,-1.,sd+lw*.28);
      rc+=c*core*(g>0.?1.7:1.)+mix(c,vec3(1),.15)*hot*g*.12+c*exp(-max(sd,0.)/(lw*.6))*g*.3+c*exp(-max(sd,0.)/(lw*2.5))*g*.05;
    }
    // comet seek
    if(uRing2.y>0.){ float da=mod(uRing2.x-ang,6.2832); float tl=step(da,.55)*pow(1.-da/.55,2.);
      float rr=abs(dist-(R-lw*.95)); rc+=vec3(1)*tl*exp(-rr*rr/(lw*lw*.06))*.8+vec3(.6,.95,1.)*tl*exp(-rr/(lw*.8))*.25;
      vec2 hp=uC+vec2(cos(uRing2.x),sin(uRing2.x))*(R-lw*.95); rc+=vec3(1)*exp(-length(P-hp)/(lw*.5))*.6; }
    col+=rc*uRing.x;
  }
  // ---------- shockwaves (chromatic edge + faint fill) ----------
  for(int i=0;i<6;i++){ vec4 w=uWave[i]; if(w.w<=0.) continue; float wd=length(P-w.xy)-w.z; float wid=2.+w.z*.012;
    vec3 ch=vec3(exp(-pow((wd-wid*.9)/wid,2.)),exp(-pow(wd/wid,2.)),exp(-pow((wd+wid*.9)/wid,2.)));
    col+=(uWaveCol[i]*.8+.2)*ch*w.w*.75 + uWaveCol[i]*exp(-abs(wd)/(wid*5.))*w.w*.18 + uWaveCol[i]*smoothstep(0.,-w.z,wd)*.035*w.w; }
  // ---------- scan sheet ----------
  if(uScan.x>0.){ float dy=P.y-uScan.y; float xm=smoothstep(uScanW.x,uScanW.x+uScan.z*.18,P.x)*smoothstep(uScanW.y,uScanW.y-uScan.z*.18,P.x);
    float line=exp(-abs(dy)/1.1); float trail=step(dy,0.)*exp(dy/(uScan.w*.45))*(.55+.45*n2(vec2(P.x*.05,P.y*.6-uT*30.)));
    float stripes=.6+.4*step(.5,fract(P.y/3.));
    col+=(vec3(1)*line*1.2+vec3(.27,.89,.93)*trail*.55*stripes)*xm;
    for(int e=0;e<2;e++){ vec2 ep=vec2(e==0?uScanW.x+uScan.z*.12:uScanW.y-uScan.z*.12,uScan.y); col+=vec3(.6,.97,1.)*exp(-length((P-ep)*vec2(.25,1.))/6.)*.9; }
    col+=vec3(.27,.89,.93)*exp(-abs(dy)/(uScan.w*.12))*.25*xm; }
  // ---------- print laser ----------
  if(uRast.x>0.){ float dy=P.y-uRast.y; float inX=smoothstep(uRastR.x-4.,uRastR.x+4.,P.x)*smoothstep(uRastR.x+uRastR.z+4.,uRastR.x+uRastR.z-4.,P.x);
    float line=exp(-abs(dy)/1.2); float heat=step(dy,0.)*exp(dy/(uRastR.w*.05));
    float flare=exp(-abs(dy)/2.5)*exp(-abs(P.x-(uRastR.x+uRastR.z*.5))/(uRastR.z*1.1));
    col+=(vec3(1)*line*1.3+uRastCol*heat*.8)*inX+mix(uRastCol,vec3(1),.4)*flare*.8;
    for(int e=0;e<2;e++){ vec2 ep=vec2(e==0?uRastR.x:uRastR.x+uRastR.z,uRast.y); col+=mix(uRastCol,vec3(1),.5)*exp(-length(P-ep)/7.)*1.1; } }
  col=1.-exp(-col*1.05); // filmic roll-off so stacked glows keep their colour instead of clipping to white
  o=vec4(col,1.);
}`;
  const VERT = `#version 300 es
in vec2 a; void main(){ gl_Position=vec4(a,0,1); }`;
  /* One fullscreen-triangle program on its own canvas. Returns null when WebGL2 or the shader is unavailable. */
  function program(frag, names, attrs) {
    const cv = document.createElement('canvas'); let gl = null;
    try { gl = cv.getContext('webgl2', attrs); } catch {}
    if (!gl) return null;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null; };
    const vs = sh(gl.VERTEX_SHADER, VERT), fs = sh(gl.FRAGMENT_SHADER, frag); if (!vs || !fs) return null;
    const pr = gl.createProgram(); gl.attachShader(pr, vs); gl.attachShader(pr, fs); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return null;
    gl.useProgram(pr); const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(pr, 'a'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const U = {}; for (const k of names) U[k] = gl.getUniformLocation(pr, k);
    const p = { cv, gl, U, ok: true };
    cv.addEventListener('webglcontextlost', e => { e.preventDefault(); p.ok = false; }); // fall back to 2D for the rest of the visit
    return p;
  }
  const size = (p, Wd, Ht, scale) => { const w = Math.max(2, Math.round(Wd * scale)), h = Math.max(2, Math.round(Ht * scale)); if (p.cv.width !== w || p.cv.height !== h) { p.cv.width = w; p.cv.height = h; p.gl.viewport(0, 0, w, h); } return [w, h]; };
  /* Safari lite mode (Dec 4 2026, Trevor: "very slow on Safari compared to desktop and Chrome"). Every GPU layer here is
     drawn on a WebGL canvas and then copied into a 2D canvas each frame; Chrome does that copy on the GPU, but Safari
     (every iPhone browser is Safari underneath) stalls the page on each copy, and its 2D canvas is slower at large sizes.
     In lite mode the layers render at a lower pixel ratio and the slow-moving sky is re-rendered every 2nd frame (banners:
     every 3rd) and reused from a plain 2D copy in between. Compare with ?fx=full or ?fx=lite (remembered on this device). */
  const LITE = (() => {
    try {
      const q = new URLSearchParams(location.search).get('fx');
      if (q === 'full' || q === 'lite') localStorage.setItem('cardbit.fx', q);
      const pick = localStorage.getItem('cardbit.fx');
      if (pick === 'full') return false; if (pick === 'lite') return true;
    } catch (e) { /* private mode: fall through to detection */ }
    const ua = navigator.userAgent || '';
    const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    return ios || (/AppleWebKit/.test(ua) && /Safari/.test(ua) && !/Chrome|Chromium|CriOS|Edg|OPR|Firefox|FxiOS|Android/.test(ua));
  })();
  const dpr = () => Math.min(LITE ? 1.25 : 1.5, window.devicePixelRatio || 1);
  const dprHi = () => Math.min(LITE ? 1.5 : 2, window.devicePixelRatio || 1); // pack opening: crisp on retina phones and laptops
  // Lite: reuse the last sky for `every - 1` frames. The copy is a plain 2D canvas, which Safari draws without a GPU stall.
  function cached(g, st, src, Wd, Ht, every) {
    if (!LITE) { g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, Wd, Ht); return; }
    const c = st.cache || (st.cache = document.createElement('canvas'));
    if (c.width !== src.width || c.height !== src.height) { c.width = src.width; c.height = src.height; st.age = every; }
    if (!(st.age < every - 1)) { const x = c.getContext('2d'); x.clearRect(0, 0, c.width, c.height); x.drawImage(src, 0, 0); st.age = 0; } else st.age++;
    g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, Wd, Ht);
  }
  /* Phone layers (Dec 8 2026, Trevor: "the banner animations and pack animations are still a bit laggy on mobile").
     Lite mode still copied each GPU canvas into the page's 2D canvas (sky every 2nd frame, reveal effects every frame),
     and on Safari each copy waits for the GPU. Now, in lite mode, a caller that passes its 2D canvas as o.layer gets the
     GPU canvas shown directly behind it (sky) or on top of it in additive blend (reveal effects), so nothing is copied.
     Skipped sky frames simply keep the last picture on screen. Desktop and Android Chrome keep the copy path. ?fx=full
     turns lite (and these layers) off. */
  const PLUS = (() => { try { return CSS.supports('mix-blend-mode', 'plus-lighter'); } catch (e) { return false; } })();
  const layerStyle = 'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;';
  // The shared sky canvas can only sit in one place; if another canvas drew with it in the last 1/4 s, use the copy path.
  function layerOk(P, host) { const now = performance.now(); if (P.host && P.host !== host && P.host.isConnected && now - (P.at || 0) < 250) return false; P.host = host; P.at = now; return true; }
  function mountLayer(cv, host, above) {
    const par = host.parentNode; if (!par) return false;
    if (cv.parentNode !== par || (above ? cv.previousSibling !== host : cv.nextSibling !== host)) {
      if (!cv.dataset.layer) { cv.dataset.layer = '1'; cv.setAttribute('aria-hidden', 'true'); cv.style.cssText = layerStyle + (above ? 'mix-blend-mode:plus-lighter;' : ''); }
      // A plain (unpositioned) 2D canvas would paint under the absolutely placed layer: lift it.
      if (!above && getComputedStyle(host).position === 'static') host.style.position = 'relative';
      par.insertBefore(cv, above ? host.nextSibling : host);
    }
    return true;
  }
  const unmount = cv => { if (cv.dataset.layer && cv.parentNode) cv.remove(); };
  const clear2d = g => { g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, g.canvas.width, g.canvas.height); g.restore(); };
  /* Quality governor: if frames keep running slow (under ~25 fps), render both layers at lower resolution.
     Dec 4 2026 fix (Trevor: the opening suddenly looked lower quality): the old governor only ever stepped DOWN, to as low
     as 41%, and kept that for the whole visit, so one busy moment (song loading, animated icons, a toast) left every later
     opening blurry. Now it ignores the first ~3/4 s of each opening, never goes below 70%, steps back up when frames are
     fast again, and every new opening starts at full quality. */
  let quality = 1, slow = 0, fast = 0, warm = 0, lastFrame = 0;
  const govern = t => {
    const dt = t - lastFrame; lastFrame = t;
    if (!(dt > 0 && dt < 250)) { warm = 0; return; } // tab hidden or paused: start over
    if (++warm < 45) return;
    if (dt > 40) { slow++; fast = 0; } else { if (slow > 0) slow--; if (dt < 24) fast++; }
    if (slow > 60 && quality > .7) { quality = Math.max(.7, quality * .85); slow = 0; fast = 0; }
    else if (fast > 180 && quality < 1) { quality = Math.min(1, quality / .85); fast = 0; }
  };
  const freshQuality = () => { quality = 1; slow = 0; fast = 0; warm = 0; };
  /* Shared phone frame pace (Dec 5 2026, Trevor: "the frame rate on the banners on mobile is a little low").
     Lite mode used to cap each home canvas (banner, snowfall, Latest Hit) at ~30 fps with its own timer, so they stepped on
     different frames and the banner sky only moved every 3rd step (~10 fps). Now every canvas asks frameGate(now): rAF
     gives all callbacks in one frame the same timestamp, so they all draw on the same frames. The banner reports what each
     frame costs (frameCost); lite starts at the full 60 fps and drops to 30 only when this phone can't keep up, then tries
     60 again later (waiting longer after each miss). Desktop and Android Chrome: always every frame. */
  const pace = { rate: 60, cost: 0, gap: 0, prev: 0, since: 0, retry: 6000, warm: 0, shown: -1 };
  /* Dec 16 2026 (Trevor, iPhone: "scrolling through the website feels like low FPS"). Measured in the iOS Simulator: the
     home page scrolled at ~22 fps while a plain page of the same height held 60, because every canvas (banner sky,
     snowfall, Latest Hit) kept drawing full speed during the scroll. While a phone is being scrolled (html.cb-scrolling,
     set by cardbit-site-calm.js), canvases draw at most ~15 times a second, all on the same frames, and go back to their
     normal pace ~200 ms after the finger stops. Mouse/trackpad computers are unchanged. */
  const FULL_PACE = true;
  const scrolling = () => document.documentElement.classList.contains('cb-scrolling');
  function frameGate(now) {
    // Trevor, Dec 16 2026 6:10 PM: "keep the banner at 60fps": no slow-down while scrolling and no 30 fps step on phones.
    if (FULL_PACE) return true;
    if (scrolling()) {
      if (now === pace.shown) return true;
      if (now - pace.shown < 1000 / 30 - 5) return false; // 30 fps while scrolling (was 15; Trevor 6:06 PM wants motion to keep going)
      pace.shown = now; return true;
    }
    if (!LITE || pace.rate === 60) return true;
    if (now === pace.shown) return true; // another canvas already drew on this display frame: draw too
    if (now - pace.shown < 1000 / 30 - 5) return false; // wait for the next 30 fps step (a late frame always draws)
    pace.shown = now; return true;
  }
  function frameCost(ms, now) {
    if (!LITE) return;
    if (scrolling()) { pace.warm = 0; pace.prev = 0; return; } // slowed on purpose while scrolling: don't count it as a miss
    const d = now - pace.prev; pace.prev = now;
    if (!(d > 0 && d < 250)) { pace.warm = 0; return; } // slide change, hidden tab: start measuring again
    /* Dec 10 2026 (Trevor: phones "still not as smooth as PC or Mac"). Measured in the iOS Simulator: the banner sat at
       30 fps about 3/4 of the time even though the page could hold 60, because a few slow frames while pictures load or
       a slide changes tripped the drop, and each retry waited twice as long (up to a minute). Now it ignores the first
       ~1.5 s after a (re)start, drops only when frames keep missing for about a second (not on one hiccup), and tries 60
       again every 6 s (12 s at most). */
    if (++pace.warm < 90) return;
    pace.cost = pace.cost ? pace.cost * .95 + ms * .05 : ms;
    pace.gap = pace.gap ? pace.gap * .95 + d * .05 : d;
    if (!pace.since) pace.since = now;
    if (pace.rate === 60 && (pace.gap > 22 || pace.cost > 12)) { // missing frames at 60: settle at an even 30
      pace.rate = 30; pace.retry = now - pace.since < 3000 ? Math.min(12000, pace.retry * 1.5) : 6000; pace.since = now; pace.gap = 0; pace.warm = 30;
    } else if (pace.rate === 30 && pace.cost < 8 && now - pace.since > pace.retry) { // headroom: try 60 again
      pace.rate = 60; pace.since = now; pace.gap = 0; pace.warm = 30;
    }
  }

  /* ---------- Background: Nebula Vault sky over a see-through digital floor ---------- */
  let bg; const bs = { W: null, mood: null, energy: 0, burst: 0, lastFinal: null, lastT: 0, time: 0 };
  const mixc = (a, b2, k) => a.map((v, i) => v + (b2[i] - v) * k);
  const nearWhite = c => { const mx = Math.max(...c), mn = Math.min(...c); return mx - mn < .25 ? mixc(c, [.42, .5, .72], .65) : c; }; // near-white (Common) would wash the nebula out: cool silver-blue instead
  /* Draws the nebula + floor into g. st carries smoothing between frames (mood, energy, burst, time); hzY/platY are canvas y. */
  function nebula(g, t, Wd, Ht, cx, cy, hzY, platY, target, energy, burst, reduced, st, res = 560, soft = 0, crisp = false, layer = null) {
    const mk = () => program(HEAD + FRAG.nebula, ['uRes', 'uTime', 'uC', 'uMood', 'uE', 'uB', 'uFloor', 'uPlat', 'uSoft'], { premultipliedAlpha: false, antialias: false, powerPreference: 'low-power' });
    // st.own: a second, small canvas on the same page (home Latest Hit tile) gets its own program, so the banner's
    // shared canvas isn't resized back and forth every frame.
    let P; if (st.own) { if (st.prog === undefined) st.prog = mk(); P = st.prog; } else { if (bg === undefined) bg = mk(); P = bg; }
    if (!P || !P.ok) return false;
    const { gl, U } = P; if (!st.own) govern(t);
    const [w, h] = size(P, Wd, Ht, Math.min(1, res * (LITE ? .7 : 1) / Math.max(Wd, Ht)) * (crisp ? dprHi() : dpr()) * quality); // opening: res 1000 at up to 2x (crisp floor grid, Dec 4 2026); banners pass their own res
    const dt = Math.max(0, Math.min(64, t - (st.lastT || t))); st.lastT = t; // clock can jump back (banner restart, seek)
    target = nearWhite(target);
    if (!st.mood) st.mood = target; st.mood = mixc(st.mood, target, 1 - Math.pow(.992, dt));
    st.energy += (energy - st.energy) * (1 - Math.pow(.99, dt));
    if (!reduced) st.time += dt / 1000 * (1 + st.energy * .6);
    gl.uniform2f(U.uRes, w, h); gl.uniform1f(U.uTime, 20 + st.time); gl.uniform2f(U.uC, cx / Wd, 1 - cy / Ht);
    gl.uniform3f(U.uMood, st.mood[0], st.mood[1], st.mood[2]); gl.uniform1f(U.uE, st.energy); gl.uniform1f(U.uB, reduced ? 0 : burst);
    gl.uniform1f(U.uFloor, hzY == null ? -1 : 1 - hzY / Ht); gl.uniform1f(U.uPlat, platY == null ? -9 : 1 - platY / Ht); gl.uniform1f(U.uSoft, soft); // null: sky only, no floor or label scrim
    const every = 2;
    if (layer && LITE && layerOk(P, layer) && mountLayer(P.cv, layer, false)) {
      // Phone layer: the sky shows straight from the GPU canvas behind the 2D canvas, which must stay see-through here.
      if (st.lw !== w || st.lh !== h || P.drawn !== st || !(st.age < every - 1)) { gl.drawArrays(gl.TRIANGLES, 0, 3); st.age = 0; st.lw = w; st.lh = h; P.drawn = st; } else st.age++;
      clear2d(g);
      return true;
    }
    unmount(P.cv);
    const reuse = /* lite: sky every 2nd frame (banners were every 3rd, ~10 fps on phones; Dec 5 2026) */ LITE && st.cache && st.cache.width === w && st.cache.height === h && st.age < every - 1;
    if (!reuse) gl.drawArrays(gl.TRIANGLES, 0, 3); // lite reuse frame: the clock still advances, only the GPU pass is skipped
    cached(g, st, P.cv, Wd, Ht, every);
    return true;
  }
  function background(g, t, o) {
    const { Wd, Ht, L, W, S } = o;
    if (bs.W !== W) { bs.W = W; bs.mood = null; bs.energy = 0; bs.burst = 0; bs.lastFinal = null; bs.lastT = 0; freshQuality(); } // a new opening starts calm, at full quality
    const dt = Math.min(64, t - (bs.lastT || t));
    if (W.ring.final && W.ring.final !== bs.lastFinal) bs.burst = 1; bs.lastFinal = W.ring.final; bs.burst *= Math.pow(.96, dt / 16);
    // Floor camera: the platform stands ON the floor. The horizon sits .2 of the height above it, so the platform's
    // .2 ellipse is true perspective; platform() and the floor rings use the same camera (L.hzY, L.platY, L.k).
    const platY = L.cy + L.ph * .53, hzY = Math.max(Ht * .3, platY - Ht * .2); L.hzY = hzY; L.platY = platY; L.k = .32;
    return nebula(g, t, Wd, Ht, L.cx, L.cy, hzY, platY, rgb(W.ring.final || (W.core.a > 0 ? W.core.color : o.packColor)), Math.max(W.platform, W.beams, W.core.a * .6), bs.burst, S.reduced, bs, 1000, 0, true, o.layer || null);
  }
  /* Same nebula + floor for other canvases (home page banners). o: {Wd, Ht, cx, cy, platY, ratio, color, energy, burst, reduced, state}.
     ratio is the platform ellipse's height/width, so the floor's perspective matches what the caller draws on it. */
  function backdrop(g, t, o) {
    const st = o.state || (o.state = {}); if (st.energy == null) { st.energy = 0; st.time = 0; }
    // floor:false = nebula sky only. floor:'soft' = home banners (Trevor Dec 1): a quiet glass floor under the scene so
    // nothing floats, faint grid near the characters only, no packets, pulse rings or label scrim. res 1600 = crisp sky.
    const sky = o.floor === false, hzY = sky ? null : Math.max(o.Ht * .12, o.platY - o.Ht * (o.ratio || .2));
    return nebula(g, t, o.Wd, o.Ht, o.cx, o.cy, hzY, sky ? null : o.platY, rgb(o.color || '#4057f5'), o.energy || 0, o.burst || 0, !!o.reduced, st, o.res || 560, o.floor === 'soft' ? 1 : 0, false, o.layer || null);
  }


  /* ---------- Platform drawn with the floor camera (glow disc, solid ring, rotating dashes, light cone) ---------- */
  function platform(g, t, o) {
    const { L, W, S, Wd, Ht, hexA, CY } = o; if (!L.hzY) return false;
    const e = W.platform, k = L.k, hz = L.hzY, Zp = k * Ht / (L.platY - hz), rx = Math.min(Wd * .42, L.ph * .62), R = rx * Zp / Ht;
    const P = (X, Z) => [L.cx + X * Ht / Z, hz + k * Ht / Z];
    const path = (r, a0 = 0, a1 = Math.PI * 2, n = 72) => { g.beginPath(); for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n, [x, y] = P(Math.cos(a) * R * r, Zp + Math.sin(a) * R * r); i ? g.lineTo(x, y) : g.moveTo(x, y); } };
    g.save(); g.globalCompositeOperation = 'lighter';
    const [, yF] = P(0, Zp - R), [, yB] = P(0, Zp + R), cy = (yF + yB) / 2;
    const rg = g.createRadialGradient(L.cx, cy, 0, L.cx, cy, rx); rg.addColorStop(0, hexA(CY, .05 + .07 * e)); rg.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = rg; path(1); g.fill();
    g.strokeStyle = hexA(CY, .28 + .22 * e); g.lineWidth = 2; path(.78); g.stroke();
    g.lineWidth = 3; for (let i = 0; i < 36; i++) { if (i % 3 === 0) continue; const a = i / 36 * Math.PI * 2 + (S.reduced ? 0 : t * .0004 * (1 + e * 3)); g.globalAlpha = .2 + .35 * e * (i % 2 ? 1 : .5); path(.95, a, a + .08, 4); g.stroke(); }
    g.globalAlpha = 1;
    if (e > 0) { const [xl, y] = P(-R * .78, Zp), [xr] = P(R * .78, Zp); const cg = g.createLinearGradient(0, y, 0, y - L.ph * 1.1); cg.addColorStop(0, hexA(CY, .07 * e)); cg.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = cg; g.beginPath(); g.moveTo(xl, y); g.lineTo(xr, y); g.lineTo(L.cx + (xr - L.cx) * .64, y - L.ph * 1.1); g.lineTo(L.cx - (xr - L.cx) * .64, y - L.ph * 1.1); g.fill(); }
    g.restore(); return true;
  }

  /* ---------- Reveal effects: scan sheet, plasma core, neon signal ring, Legendary rays, shockwaves, print laser ---------- */
  const wv = new Float32Array(24), wc = new Float32Array(18), sg = new Float32Array(15), sgg = new Float32Array(5);
  let fx; const FX_U = ['uRes', 'uPx', 'uH', 'uT', 'uC', 'uCore', 'uCoreCol', 'uRing', 'uRing2', 'uSeg', 'uSegG', 'uBeam', 'uBeamCol', 'uWave', 'uWaveCol', 'uScan', 'uScanW', 'uRast', 'uRastR', 'uRastCol'];
  function effects(g, t, o) {
    const { Wd, Ht, L, W, S, segs } = o;
    const live = W.core.a > 0 || W.ring.a > 0 || W.beams > 0 || W.waves.length || (W.scanOn && W.scan < 1) || W.raster;
    const lay = !!(o.layer && LITE && PLUS);
    if (!live) { if (fx && fx.ok && fx.cv.dataset.layer && fx.dirty) { fx.gl.clearColor(0, 0, 0, 1); fx.gl.clear(fx.gl.COLOR_BUFFER_BIT); fx.dirty = false; } return true; } // nothing to draw: skip the GPU pass entirely (a shown layer is wiped to black, which adds nothing)
    if (fx === undefined) fx = program(FX_FRAG, FX_U, { premultipliedAlpha: true, antialias: false, alpha: false, powerPreference: 'low-power' });
    if (!fx || !fx.ok) return false;
    const { gl, U, cv } = fx;
        const [w, h] = size(fx, Wd, Ht, Math.min(1, (o.res || 1600) / Math.max(Wd, Ht)) * (o.res ? dpr() : dprHi()) * quality); // opening: near full res at up to 2x (was 85% of 1100, Dec 4 2026)
    gl.uniform2f(U.uRes, w, h); gl.uniform1f(U.uPx, Wd / w); gl.uniform1f(U.uH, Ht); gl.uniform1f(U.uT, (S.reduced ? 0 : t) / 1000); gl.uniform2f(U.uC, L.cx, L.cy);
    gl.uniform4f(U.uCore, W.core.a, W.core.r, 0, 0); gl.uniform3fv(U.uCoreCol, rgb(W.core.color));
    const R = L.R * W.ring.scale; gl.uniform4f(U.uRing, W.ring.a, R, Math.max(6, R * .085), W.ring.shatter); gl.uniform4f(U.uRing2, W.ring.seek, W.ring.seekOn ? 1 : 0, 0, 0);
    for (let k = 0; k < 5; k++) { const s = segs[k]; sg.set(rgb(s.c), k * 3); sgg[k] = s.g; } gl.uniform3fv(U.uSeg, sg); gl.uniform1fv(U.uSegG, sgg);
    gl.uniform4f(U.uBeam, W.beams, Math.max(Wd, Ht) * 1.1, 0, 0); gl.uniform3fv(U.uBeamCol, rgb(W.beamColor));
    wv.fill(0); for (let i = 0; i < Math.min(6, W.waves.length); i++) { const r = W.waves[W.waves.length - 1 - i]; wv.set([r.x, r.y, r.r, Math.max(0, r.a)], i * 4); wc.set(rgb(r.c), i * 3); }
    gl.uniform4fv(U.uWave, wv); gl.uniform3fv(U.uWaveCol, wc);
    if (W.scanOn && W.scan < 1 && W.pack?.box) { const y = W.pack.box.y + L.ph * W.scan, bw = L.pw * 1.5; gl.uniform4f(U.uScan, 1, y, bw, L.ph * .13); gl.uniform2f(U.uScanW, L.cx - bw / 2, L.cx + bw / 2); } else gl.uniform4f(U.uScan, 0, 0, 0, 0);
    const r = W.raster; if (r && r.line < 1) { const x = L.cx - L.cw / 2, y = L.cy - L.ch / 2; gl.uniform4f(U.uRast, 1, y + L.ch * r.line, 0, 0); gl.uniform4f(U.uRastR, x, y, L.cw, L.ch); gl.uniform3fv(U.uRastCol, rgb(r.color)); } else gl.uniform4f(U.uRast, 0, 0, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (W.ring.a > 0) { const lw = Math.max(6, R * .085); g.save(); g.globalAlpha = W.ring.a * Math.max(0, 1 - W.ring.shatter * 5) * .8; g.strokeStyle = 'rgba(2,9,13,.85)'; g.lineWidth = lw * 3.4; g.beginPath(); g.arc(L.cx, L.cy, R, 0, Math.PI * 2); g.stroke(); g.restore(); } // dark track under the ring: tier colours stay readable on a bright nebula
    // Phone layer: the effects canvas (opaque, black = nothing) sits on top of the 2D canvas in additive blend, the same
    // result as the 'lighter' copy below without copying it.
    if (lay && mountLayer(cv, o.layer, true)) { fx.dirty = true; return true; }
    unmount(cv);
    g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = 1; g.imageSmoothingQuality = 'high'; g.drawImage(cv, 0, 0, Wd, Ht); g.restore();
    return true;
  }
  /* Soft glow sprite for sparks, cached per colour. */
  const sprites = new Map();
  function glow(c) { if (!sprites.has(c)) { const s = document.createElement('canvas'); s.width = s.height = 32; const x = s.getContext('2d'); const gr = x.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, '#fff'); gr.addColorStop(.25, c); gr.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = gr; x.fillRect(0, 0, 32, 32); sprites.set(c, s); } return sprites.get(c); }

  window.CardbitStage = { background, backdrop, platform, effects, glow, lite: LITE, frameGate, frameCost, pace };
})();
