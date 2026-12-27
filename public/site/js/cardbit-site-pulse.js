/* Cardbit site analytics beacon (first-party; read only by Cardbit staff in Card Broker).
   Sends a "view" for each page (including in-page navigation) and a "ping" every 60 s while the
   tab is visible, so staff can see how many people are on the site right now. A tap on a link to
   Poke-Collect or Whatnot sends "out", so staff can count how many people Cardbit sends there; a link
   with data-place is counted under that name instead of its page. */
(function () {
  "use strict";
  if (window.__cardbitPulse) return;
  window.__cardbitPulse = true;
  var url = "/api/pulse";
  var last = "";
  var firstReferrer = document.referrer || "";
  function send(kind, href, place) {
    var body = JSON.stringify({ k: kind, p: location.pathname + location.search, r: kind === "view" && !last ? firstReferrer : "", u: href, w: place || undefined });
    try {
      if (navigator.sendBeacon && navigator.sendBeacon(url, new Blob([body], { type: "text/plain" }))) return;
    } catch (e) {}
    try {
      fetch(url, { method: "POST", body: body, credentials: "same-origin", keepalive: true, headers: { "Content-Type": "text/plain" } });
    } catch (e) {}
  }
  function view() {
    var here = location.pathname;
    if (here === last) return;
    send("view");
    last = here;
  }
  ["pushState", "replaceState"].forEach(function (name) {
    var original = history[name];
    if (typeof original !== "function") return;
    history[name] = function () {
      var out = original.apply(this, arguments);
      setTimeout(view, 0);
      return out;
    };
  });
  function out(e) {
    if (e.type === "auxclick" && e.button !== 1) return;
    var path = e.composedPath ? e.composedPath() : [];
    for (var i = 0; i < path.length; i++) {
      var a = path[i];
      if (a && a.tagName === "A" && a.href) {
        if (/^https:\/\/(www\.)?(poke-collect|whatnot)\.com\//i.test(a.href)) send("out", a.href, a.getAttribute("data-place"));
        return;
      }
    }
  }
  document.addEventListener("click", out, true);
  document.addEventListener("auxclick", out, true);
  window.addEventListener("popstate", function () { setTimeout(view, 0); });
  setInterval(function () {
    if (document.visibilityState === "visible") send("ping");
  }, 60000);
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible") send("ping");
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", view);
  else view();
})();
