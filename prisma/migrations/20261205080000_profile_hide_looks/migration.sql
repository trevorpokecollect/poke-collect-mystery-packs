-- Customize: hide earned or seasonal looks (Trevor, Dec 4 2026: "never force people to have a customization option").
-- Values: "santa-hat", "winter-scarf". Additive only.
ALTER TABLE "CardbitProfile" ADD COLUMN "hideLooks" TEXT[] DEFAULT ARRAY[]::TEXT[];
