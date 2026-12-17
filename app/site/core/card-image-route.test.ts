import { describe, expect, it } from "vitest";
import { cardImageSource, smallWidth } from "../../routes/api.card-image";

describe("card image copy route", () => {
  it("accepts TCGplayer product image URLs only", () => {
    expect(cardImageSource("https://product-images.tcgplayer.com/fit-in/400x400/716200.jpg")?.href).toBe("https://product-images.tcgplayer.com/fit-in/400x400/716200.jpg");
    expect(cardImageSource("https://tcgplayer-cdn.tcgplayer.com/product/716200_in_1000x1000.jpg")).not.toBeNull();
    for (const bad of [
      null, "http://product-images.tcgplayer.com/fit-in/400x400/1.jpg", "https://evil.com/fit-in/400x400/1.jpg",
      "https://product-images.tcgplayer.com/fit-in/400x400/1.jpg?x=1", "https://product-images.tcgplayer.com/../admin",
      "https://product-images.tcgplayer.com.evil.com/fit-in/400x400/1.jpg", "https://user@product-images.tcgplayer.com/fit-in/400x400/1.jpg",
    ]) expect(cardImageSource(bad)).toBeNull();
  });

  it("accepts Card Broker Unlimited copies and only the small widths", () => {
    expect(cardImageSource("https://app.cardbroker.app/card-image/unlimited/89162.jpg")).not.toBeNull();
    expect(cardImageSource("https://cardbit.cardbroker.app/card-image/unlimited/89162.jpg")).not.toBeNull();
    for (const bad of ["https://app.cardbroker.app/card-image/other/1.jpg", "https://app.cardbroker.app/staff/cardbit", "https://evil.cardbroker.app/card-image/unlimited/1.jpg"])
      expect(cardImageSource(bad)).toBeNull();
    expect(smallWidth("200")).toBe(200);
    expect(smallWidth("400")).toBe(400);
    for (const bad of [null, "", "201", "4000", "abc"]) expect(smallWidth(bad)).toBeNull();
  });
});
