// The signed note of this browser's ad cookie choice, for the link that opens Chrome or Safari (app/site/promos/app-choice.server.ts).
import type { LoaderFunctionArgs } from "react-router";
import { choiceToCarry } from "../site/promos/app-choice.server";

export async function loader({ request }: LoaderFunctionArgs) {
  if (process.env.CARDBIT_SITE !== "on") return new Response("Not found", { status: 404 });
  const site = request.headers.get("sec-fetch-site");
  const cc = site && site !== "same-origin" ? null : choiceToCarry(request);
  return new Response(JSON.stringify({ cc }), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}
