import { describe, expect, it } from "vitest";
import { createPrivateKey, generateKeyPairSync } from "node:crypto";
import { appleKeyPem } from "./oauth.server";

// Every way the Apple .p8 key has been seen pasted into Railway must still decode (Dec 4 2026 Apple sign-in outage).
describe("appleKeyPem", () => {
  const pem = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const body = pem.split("\n").filter((l) => l && !l.startsWith("-----")).join("");
  const forms: Record<string, string> = {
    pem,
    escaped: pem.replace(/\n/g, "\\n"),
    quoted: `"${pem.replace(/\n/g, "\\n")}"`,
    crlf: pem.replace(/\n/g, "\r\n"),
    oneLineSpaces: pem.replace(/\n/g, " "),
    bare: body,
    bareSpaced: body.match(/.{1,64}/g)!.join(" "),
  };
  for (const [name, raw] of Object.entries(forms)) {
    it(`decodes a key pasted as ${name}`, () => {
      expect(() => createPrivateKey(appleKeyPem(raw))).not.toThrow();
    });
  }
});
