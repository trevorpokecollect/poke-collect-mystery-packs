import {startGiveawayClock} from "./giveaway/clock.server";
import { PassThrough } from "stream";
import { renderToPipeableStream } from "react-dom/server";
import { ServerRouter } from "react-router";
import { createReadableStreamFromReadable } from "@react-router/node";
import { type EntryContext } from "react-router";
import { isbot } from "isbot";
import { addDocumentResponseHeaders } from "./shopify.server";
import { SITE_ENABLED, htmlResponse, storefrontShell } from "./site/shell.server";
import "./site/boot.server";
import { homeJsonLd, pageSeo, seoBlock } from "./site/seo-content.server";
import db from "./db.server";
import { adPackFor } from "./site/promos/ad-pack.server";
import { gatePass, previewRedirect } from "./site/waitlist/gate.server";
import { waitlistResponse } from "./site/waitlist/page.server";

startGiveawayClock();

export const streamTimeout = 5000;

export default async function handleRequest(
  request: Request,
  responseStatusCode: number,
  responseHeaders: Headers,
  reactRouterContext: EntryContext
) {
  // Cardbit standalone site (CARDBIT_SITE=on only): the home page is the storefront shell.
  // The _index route stays the Shopify app's install page everywhere else.
  const url = new URL(request.url);
  if (SITE_ENABLED() && url.pathname === "/" && !url.searchParams.has("shop")) {
    // Coming-soon mode (CARDBIT_WAITLIST=on): the public sees the waitlist; staff use ?preview=<key>.
    const preview = previewRedirect(request);
    if (preview) return preview;
    if (!gatePass(request)) return waitlistResponse();
    // Search: page text, pack links and Organization data for crawlers (Dec 11 2026, seo-content.server.ts).
    // Ad clicks: the free pack first (SITE_AD_PACK, ad-pack.ts).
    const [seo, adPack] = await Promise.all([pageSeo(db, ""), adPackFor(db, request).catch(() => null)]);
    return htmlResponse(storefrontShell({ title: "cardbit · Open Pokémon Packs Online", indexPath: "/", seo: seoBlock(seo.html), head: homeJsonLd(), top: adPack }));
  }
  addDocumentResponseHeaders(request, responseHeaders);
  const userAgent = request.headers.get("user-agent");
  const callbackName = isbot(userAgent ?? '')
    ? "onAllReady"
    : "onShellReady";

  return new Promise((resolve, reject) => {
    const { pipe, abort } = renderToPipeableStream(
      <ServerRouter
        context={reactRouterContext}
        url={request.url}
      />,
      {
        [callbackName]: () => {
          const body = new PassThrough();
          const stream = createReadableStreamFromReadable(body);

          responseHeaders.set("Content-Type", "text/html");
          resolve(
            new Response(stream, {
              headers: responseHeaders,
              status: responseStatusCode,
            })
          );
          pipe(body);
        },
        onShellError(error) {
          reject(error);
        },
        onError(error) {
          responseStatusCode = 500;
          console.error(error);
        },
      }
    );

    // Automatically timeout the React renderer after 6 seconds, which ensures
    // React has enough time to flush down the rejected boundary contents
    setTimeout(abort, streamTimeout + 1000);
  });
}
