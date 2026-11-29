import { describe, expect, it } from "vitest";
import { blinkNonceSeed, deriveBlinkNonceAddress } from "../app/lib/blink-redemption-nonce";

const OWNER = "6v9zQGpMcxKqbgRXJdVfKGVFrGm5xKQ7mXJmHnbKzVkb";
const TOKEN = "a".repeat(64);

describe("nonce durable de Blink", () => {
  it("genera una semilla estable, única por servicio y dentro del límite del sistema", () => {
    expect(blinkNonceSeed(TOKEN, 3)).toBe("blink:aaaaaaaaaaaaaaaaaaaa:3");
    expect(blinkNonceSeed(TOKEN, 4)).not.toBe(blinkNonceSeed(TOKEN, 3));
    expect(blinkNonceSeed(TOKEN, 255).length).toBeLessThanOrEqual(32);
  });

  it("deriva direcciones distintas para servicios distintos del mismo enlace", async () => {
    const first = await deriveBlinkNonceAddress(OWNER, TOKEN, 1);
    const second = await deriveBlinkNonceAddress(OWNER, TOKEN, 2);
    expect(first).not.toBe(second);
  });

  it("deriva direcciones distintas para enlaces distintos del mismo servicio", async () => {
    const first = await deriveBlinkNonceAddress(OWNER, "a".repeat(64), 1);
    const second = await deriveBlinkNonceAddress(OWNER, "b".repeat(64), 1);
    expect(first).not.toBe(second);
  });

  it("rechaza tokens y servicios inválidos", () => {
    expect(() => blinkNonceSeed("token-corto", 1)).toThrow("Token de canje inválido.");
    expect(() => blinkNonceSeed(TOKEN, 256)).toThrow("Identificador de servicio inválido.");
  });
});
