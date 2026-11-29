import {
  getBase64Encoder,
  getCompiledTransactionMessageDecoder,
  getTransactionDecoder,
  getTransactionLifetimeConstraintFromCompiledTransactionMessage,
} from "@solana/kit";

/**
 * Decodifica una transacción en wire format y comprueba que usa un nonce
 * durable. `assertIsTransactionWithDurableNonceLifetime` solo funciona sobre
 * transacciones construidas en memoria: el decoder de wire no expone
 * `lifetimeConstraint`, así que hay que leerlo del mensaje compilado.
 */
export async function decodeDurableNonceTransaction(wireTransaction: string) {
  const transaction = getTransactionDecoder().decode(getBase64Encoder().encode(wireTransaction));
  const compiled = getCompiledTransactionMessageDecoder().decode(transaction.messageBytes);
  const lifetime = await getTransactionLifetimeConstraintFromCompiledTransactionMessage(compiled);
  if (!("nonce" in lifetime)) {
    throw new Error("La transacción no usa un nonce durable.");
  }
  return { transaction, nonceAccountAddress: lifetime.nonceAccountAddress };
}
