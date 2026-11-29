import { describe, expect, it } from "vitest";
import {
  address,
  appendTransactionMessageInstruction,
  createNoopSigner,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  partiallySignTransactionMessageWithSigners,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  setTransactionMessageLifetimeUsingDurableNonce,
  type Blockhash,
  type Nonce,
} from "@solana/kit";
import { SYSTEM_PROGRAM_ADDRESS } from "@solana-program/system";
import { decodeDurableNonceTransaction } from "../app/lib/blink-redemption-transaction";

const OWNER = "6v9zQGpMcxKqbgRXJdVfKGVFrGm5xKQ7mXJmHnbKzVkb";
const OWNER_ADDRESS = address(OWNER);

const buildTransaction = async (durable: boolean) => {
  const signer = createNoopSigner(address(OWNER));
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (tx) => setTransactionMessageFeePayerSigner(signer, tx),
    (tx) => appendTransactionMessageInstruction({
      programAddress: SYSTEM_PROGRAM_ADDRESS,
      accounts: [],
      data: new Uint8Array([1]),
    }, tx),
    (tx) => durable
      ? setTransactionMessageLifetimeUsingDurableNonce({
          nonce: OWNER as Nonce,
          nonceAccountAddress: OWNER_ADDRESS,
          nonceAuthorityAddress: OWNER_ADDRESS,
        }, tx)
      : setTransactionMessageLifetimeUsingBlockhash({
          blockhash: OWNER as Blockhash,
          lastValidBlockHeight: 100n,
        }, tx),
  );
  return getBase64EncodedWireTransaction(
    await partiallySignTransactionMessageWithSigners(message),
  );
};

describe("decodificación de nonce durable de Blink", () => {
  it("lee la dirección del nonce desde el wire format", async () => {
    const decoded = await decodeDurableNonceTransaction(await buildTransaction(true));
    expect(decoded.nonceAccountAddress).toBe(OWNER);
    expect(Object.keys(decoded.transaction.signatures)).toContain(OWNER);
  });

  it("rechaza transacciones con lifetime de blockhash", async () => {
    await expect(decodeDurableNonceTransaction(await buildTransaction(false)))
      .rejects.toThrow("La transacción no usa un nonce durable.");
  });
});
