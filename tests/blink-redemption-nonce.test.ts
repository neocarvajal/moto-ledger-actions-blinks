import { describe, expect, it } from "vitest";
import { blinkNonceSeed, deriveBlinkNonceAddress } from "../app/lib/blink-redemption-nonce";

const OWNER = "6v9zQGpMcxKqbgRXJdVfKGVFrGm5xKQ7mXJmHnbKzVkb";

describe("nonce durable de Blink", () => {
  it("genera una semilla estable y dentro del límite del sistema", () => {
    const token = "a".repeat(64);
    expect(blinkNonceSeed(token)).toBe("blink:aaaaaaaaaaaaaaaaaaaaaaaa");
    expect(blinkNonceSeed(token).length).toBeLessThanOrEqual(32);
  });

  it("deriva direcciones distintas para tokens distintos del mismo owner", async () => {
    const first = await deriveBlinkNonceAddress(OWNER, "a".repeat(64));
    const second = await deriveBlinkNonceAddress(OWNER, "b".repeat(64));
    expect(first).not.toBe(second);
  });

  it("rechaza tokens que no corresponden a un enlace", () => {
    expect(() => blinkNonceSeed("token-corto")).toThrow("Token de canje inválido.");
  });
});
