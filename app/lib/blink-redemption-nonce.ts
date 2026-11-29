import { address, createAddressWithSeed, type Address } from "@solana/kit";
import { SYSTEM_PROGRAM_ADDRESS } from "@solana-program/system";

/** Semilla determinista del nonce durable asociado a un enlace Blink. */
export function blinkNonceSeed(token: string) {
  if (!/^[a-f0-9]{64}$/.test(token)) throw new Error("Token de canje inválido.");
  return `blink:${token.slice(0, 24)}`;
}

/** Dirección del nonce account que autoriza la transacción del enlace. */
export async function deriveBlinkNonceAddress(owner: string, token: string): Promise<Address> {
  return createAddressWithSeed({
    baseAddress: address(owner),
    programAddress: SYSTEM_PROGRAM_ADDRESS,
    seed: blinkNonceSeed(token),
  });
}
