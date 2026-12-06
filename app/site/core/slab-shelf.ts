// Graded slab storage (Trevor, Dec 6 2026): slabs get their own shelves, apart from the 20-card slots singles use.
// For now each slab shelf holds 6 boxes, each box has 2 rows, and each row holds 40 slabs ("subject to change").
// One stored slot number = one slab row; the pocket is the slab's place in that row (1..40). Stored numbers start at
// 200001 so they never meet the singles shelf (10001..99999) and never change; only the label does if the layout changes.
// Sealed product has no sorting (Trevor): it is stored without a slot and shows "Sealed Shelf".
export const SLAB_FIRST_SLOT = 200_001;
export const SLABS_PER_ROW = 40;
export const SLAB_ROWS_PER_BOX = 2;
export const SLAB_BOXES_PER_SHELF = 6;
export const SLAB_MAX_BOX = 500;
export const SLAB_LAST_SLOT = SLAB_FIRST_SLOT + SLAB_MAX_BOX * SLAB_ROWS_PER_BOX - 1;

export const isSlabSlot = (slot: number | null | undefined): slot is number =>
  slot != null && Number.isInteger(slot) && slot >= SLAB_FIRST_SLOT && slot <= SLAB_LAST_SLOT;

/** First and last stored slot (= row) of a slab box. */
export const slabBoxSlots = (box: number) => ({
  first: SLAB_FIRST_SLOT + (box - 1) * SLAB_ROWS_PER_BOX,
  last: SLAB_FIRST_SLOT + box * SLAB_ROWS_PER_BOX - 1,
});

export const slabAddress = (slot: number) => {
  const i = Math.max(0, slot - SLAB_FIRST_SLOT);
  const box = Math.floor(i / SLAB_ROWS_PER_BOX) + 1;
  return { shelf: Math.ceil(box / SLAB_BOXES_PER_SHELF), box, row: (i % SLAB_ROWS_PER_BOX) + 1, slot };
};

/** "Slab Shelf 1 · Box 2 · Row 1 · Slab 7". */
export const slabLabel = (slot: number, pocket?: number | null) => {
  const a = slabAddress(slot);
  return `Slab Shelf ${a.shelf} · Box ${a.box} · Row ${a.row}${pocket != null ? ` · Slab ${pocket}` : ""}`;
};

export const SEALED_LABEL = "Sealed Shelf";

export const itemKind = (k: unknown): "card" | "slab" | "sealed" => (k === "slab" || k === "sealed" ? k : "card");
