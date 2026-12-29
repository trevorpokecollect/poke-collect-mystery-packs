// What kind of sealed product a copy is, from the sealed type staff picked and its name. Pure, no database.
type Sealed = { sealedType?: string | null; name?: string | null; title?: string | null };

/** A sealed type that is one booster pack (not a box, display, bundle, case, tin, blister or collection). */
export const isBoosterPackType = (t: string | null | undefined) =>
  /\bbooster\s*pack\b|^\s*(sleeved\s+)?booster\s*$|^\s*pack\s*$/i.test(t ?? "") && !/\b(box|display|bundle|case|tin|blister|collection|elite|etb|lot)\b/i.test(t ?? "");
/** Whole boxes of packs, displays, cases and lots: the big prizes a Box Hunt hides. "Elite Trainer Box" and "Booster Bundle" are not. */
export const isBigSealed = (c: Sealed) => /\bbooster[\s_-]*(box|display)\b|\bdisplay\b|\bcase\b|\blot\b/i.test(`${c.sealedType ?? ""} | ${c.name ?? c.title ?? ""}`);

/** Shipping weight (oz) when staff left it out. */
export const SEALED_OZ = 16;
export function sealedOz(c: Sealed) {
  const t = `${c.sealedType ?? ""} ${c.name ?? c.title ?? ""}`;
  return /ultra[\s-]*premium/i.test(t) ? 80 : /elite trainer box|\betb\b/i.test(t) ? 36 : SEALED_OZ;
}
