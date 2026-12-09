/* Cardbit site: transparent slab video in every browser (Trevor, Dec 8 2026: "The dark background doesn't look good
   on mobile at all, it needs to be transparent").
   The render worker writes a stacked-alpha MP4: colour in the top half, the alpha mask as grey in the bottom half
   (plain H.264, so iPhones play it and every browser decodes it in hardware). This draws that video onto a canvas
   through WebGL, putting the two halves back together as one transparent picture.
     CardbitAlphaVideo.ok()        -> true when WebGL can draw it (else callers fall back to the ordinary MP4)
     CardbitAlphaVideo.attach(v)   -> v is a <video> already in the page; adds a <canvas> right after it with the same
                                      classes plus "is-alpha-cv", marks the video "is-src" (kept in the page, invisible,
                                      so play/pause/playbackRate/currentTime on it keep working). Returns the canvas or null.
   Looks only: it shows a file the server already chose for this slab. */
(() => {
  'use strict';
  let support = null;
  function ok() {
    if (support !== null) return support;
    try { const c = document.createElement('canvas'); support = !!(c.getContext('webgl', { premultipliedAlpha: true }) || c.getContext('experimental-webgl')); }
    catch { support = false; }
    return support;
  }
  const VS = 'attribute vec2 p;varying vec2 uv;void main(){uv=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}';
  // top half colour, bottom half alpha; output premultiplied
  const FS = 'precision mediump float;varying vec2 uv;uniform sampler2D t;void main(){vec3 c=texture2D(t,vec2(uv.x,uv.y*.5)).rgb;float a=texture2D(t,vec2(uv.x,.5+uv.y*.5)).g;gl_FragColor=vec4(c*a,a);}';

  function attach(v) {
    if (!v || !ok()) return null;
    const cv = document.createElement('canvas');
    cv.className = v.className + ' is-alpha-cv';
    cv.setAttribute('aria-hidden', 'true');
    const gl = cv.getContext('webgl', { premultipliedAlpha: true, alpha: true, antialias: false, preserveDrawingBuffer: false }) || cv.getContext('experimental-webgl');
    if (!gl) return null;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return null;
    gl.useProgram(pr);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.clearColor(0, 0, 0, 0);
    v.classList.add('is-src');
    v.after(cv);
    let lastT = -1, shown = false, texW = 0, texH = 0;
    const draw = () => {
      if (v.readyState < 2 || !v.videoWidth) return;
      const w = v.videoWidth, h = v.videoHeight >> 1;
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; gl.viewport(0, 0, w, h); lastT = -1; }
      if (v.currentTime === lastT && v.paused) return;
      lastT = v.currentTime;
      // first frame allocates the texture; later frames reuse it (no re-allocation per frame: smoother on phones)
      try {
        if (texW !== v.videoWidth || texH !== v.videoHeight) { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, v); texW = v.videoWidth; texH = v.videoHeight; }
        else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGB, gl.UNSIGNED_BYTE, v);
      } catch { texW = 0; return; }
      gl.clear(gl.COLOR_BUFFER_BIT); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      // first real frame on screen: the parent gets "is-alpha-live" so a poster still under the canvas can fade out
      // (Trevor Dec 9 2026: the slab vanished on the reveal until the video had loaded)
      if (!shown) { shown = true; v.parentElement?.classList.add('is-alpha-live'); v.dispatchEvent(new Event('alphaframe')); }
    };
    // one draw per decoded frame where the browser can say when a frame is ready, else every animation frame
    if ('requestVideoFrameCallback' in v) {
      const tick = () => { if (!v.isConnected) return; draw(); v.requestVideoFrameCallback(tick); };
      v.requestVideoFrameCallback(tick);
      v.addEventListener('loadeddata', draw); v.addEventListener('seeked', draw); v.addEventListener('emptied', () => { shown = false; v.parentElement?.classList.remove('is-alpha-live'); });
    } else {
      const loop = () => { if (!v.isConnected) return; draw(); requestAnimationFrame(loop); };
      requestAnimationFrame(loop);
    }
    return cv;
  }
  window.CardbitAlphaVideo = Object.freeze({ ok, attach });
  // Any <video data-alpha> the site adds (opening reveal, Vault page) is drawn transparent automatically.
  const scan = root => { if (!(root instanceof Element)) return; const list = root.matches('video[data-alpha]') ? [root] : root.querySelectorAll('video[data-alpha]'); for (const v of list) if (!v.dataset.alphaOn) { v.dataset.alphaOn = '1'; if (!attach(v)) v.removeAttribute('data-alpha'); } };
  const start = () => { scan(document.body); new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) scan(n); }).observe(document.body, { childList: true, subtree: true }); };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start, { once: true });
})();
