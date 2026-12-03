// Cardbit buyback rate (Trevor, Dec 2 2026: raised from 80% to 85%). A vaulted card sells back for this share of its
// Cardbit price (the Poke-Collect shelf price for that condition), rounded half up once per copy. Card Broker prices
// each copy's offer with the same rate (site-pricing.server.ts BUYBACK_PCT); keep the two equal.
export const BUYBACK_SHARE = 0.85;
/** Buyback offer in Cardbits for a Cardbit price, rounded half up once. */
export const buybackBitsFor = (priceBits: number) => Math.floor((priceBits * Math.round(BUYBACK_SHARE * 100)) / 100 + 0.5);
