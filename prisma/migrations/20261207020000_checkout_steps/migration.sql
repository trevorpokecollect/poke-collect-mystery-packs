-- Buy Cardbits window steps (Dec 6 2026, Trevor: "a lot of abandoned checkouts compared to the top ups"). The window opens a
-- PENDING top-up the moment it appears, so a pending row alone means "looked at Buy", not "tried to pay". This records what
-- the shopper did in the window (wallets offered, card form, Pay tapped, last error, closed) so staff can tell them apart.
ALTER TABLE "SiteTopup" ADD COLUMN "checkoutSteps" JSONB;
