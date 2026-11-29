import { address, createAddressWithSeed, type Address } from "@solana/kit";
import { SYSTEM_PROGRAM_ADDRESS } from "@solana-program/system";

/**
 * Semilla determinista del nonce durable de un servicio dentro de un enlace.
 * Cada servicio necesita su propio nonce: un nonce account solo puede
 * consumirse una vez, así que varias transacciones preautorizadas no pueden
 * compartirlo.
 */
export function blinkNonceSeed(token: string, serviceId: number) {
  if (!/^[a-f0-9]{64}$/.test(token)) throw new Error("Token de canje inválido.");
  if (!Number.isInteger(serviceId) || serviceId < 0 || serviceId > 255) {
    throw new Error("Identificador de servicio inválido.");
  }
  const seed = `blink:${token.slice(0, 20)}:${serviceId}`;
  if (seed.length > 32) throw new Error("La semilla del nonce excede el límite del sistema.");
  return seed;
}

/** Dirección del nonce account que autoriza la transacción de un servicio. */
export async function deriveBlinkNonceAddress(
  owner: string,
  token: string,
  serviceId: number,
): Promise<Address> {
  return createAddressWithSeed({
    baseAddress: address(owner),
    programAddress: SYSTEM_PROGRAM_ADDRESS,
    seed: blinkNonceSeed(token, serviceId),
  });
}
