// Printable packing slip for one site shipment (staff only).
import type { LoaderFunctionArgs } from "react-router";
import prisma from "../db.server";
import { currentStaffCandidate } from "../site/core/auth.server";
import { packingSlipHtml, slipCards } from "../site/shipping/packing-slip";
import { notFound, staffUser } from "../site/shipping/staff.server";

export async function loader({ request, params }: LoaderFunctionArgs) {
  const staff = await staffUser(request, (r) => currentStaffCandidate(prisma, r));
  if (!staff) return notFound();
  const s = await prisma.siteShipment.findUnique({ where: { id: params.id ?? "" }, include: { items: true } });
  if (!s) return notFound();
  return new Response(packingSlipHtml(s, new Date(), await slipCards(prisma, s)), {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}
