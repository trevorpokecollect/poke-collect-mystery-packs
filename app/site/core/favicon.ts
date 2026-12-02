// One favicon set for every cardbit.com page (Trevor, Dec 2 2026: /pass showed the old framework "R" icon because
// pages without these tags fell back to /favicon.ico). Every HTML shell on the site includes FAVICON_TAGS.
// Source art: public/site/assets/cardbit-brand-emblem.png (the B emblem). Bump FAVICON_V when the art changes so
// browsers drop their cached tab icon.
export const FAVICON_V = "2";

const v = `?v=${FAVICON_V}`;

/** Links and tags for <head>: ico (16–64), PNG 16/32/48/96, apple-touch-icon, web app manifest. */
export const FAVICON_TAGS = [
  `<link rel="icon" href="/favicon.ico${v}" sizes="any">`,
  `<link rel="icon" type="image/png" sizes="16x16" href="/site/img/app/favicon-16.png${v}">`,
  `<link rel="icon" type="image/png" sizes="32x32" href="/site/img/app/favicon-32.png${v}">`,
  `<link rel="icon" type="image/png" sizes="48x48" href="/site/img/app/favicon-48.png${v}">`,
  `<link rel="icon" type="image/png" sizes="96x96" href="/site/img/app/favicon-96.png${v}">`,
  `<link rel="apple-touch-icon" sizes="180x180" href="/site/img/app/icon-180.png${v}">`,
  `<link rel="manifest" href="/site/manifest.webmanifest">`,
  `<meta name="apple-mobile-web-app-title" content="Cardbit">`,
].join("");
