import { Links, Meta, Outlet, Scripts, ScrollRestoration, type MiddlewareFunction } from "react-router";
import { canonicalRedirect } from "./site/canonical.server";
import { FAVICON_V } from "./site/core/favicon";

export const middleware: MiddlewareFunction<Response>[] = [
  async ({ request }, next) => canonicalRedirect(request) ?? next(),
];

export default function App() {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        {/* Same Cardbit favicon set as every server-rendered page (app/site/core/favicon.ts). */}
        <link rel="icon" href={`/favicon.ico?v=${FAVICON_V}`} sizes="any" />
        <link rel="icon" type="image/png" sizes="32x32" href={`/site/img/app/favicon-32.png?v=${FAVICON_V}`} />
        <link rel="apple-touch-icon" sizes="180x180" href={`/site/img/app/icon-180.png?v=${FAVICON_V}`} />
        <link rel="manifest" href="/site/manifest.webmanifest" />
        <link rel="preconnect" href="https://cdn.shopify.com/" />
        <link
          rel="stylesheet"
          href="https://cdn.shopify.com/static/fonts/inter/v4/styles.css"
        />
        <Meta />
        <Links />
      </head>
      <body>
        <Outlet />
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}
