import {
  address,
  assertIsTransactionWithinSizeLimit,
  getAbortablePromise,
  getCompiledTransactionMessageDecoder,
  getTransactionCodec,
  getTransactionLifetimeConstraintFromCompiledTransactionMessage,
  type TransactionSigner,
} from "@solana/kit";
import { SolanaSignTransaction } from "@solana/wallet-standard-features";
import { getWalletAccountFeature } from "@wallet-standard/ui";
import { getWalletAccountForUiWalletAccount } from "@wallet-standard/ui-registry";

function bytesEqual(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

type SolflareProvider = {
  isSolflare?: boolean;
  signTransaction?: (tx: unknown) => Promise<unknown>;
  signAllTransactions?: (txs: unknown[]) => Promise<unknown[]>;
};

function getSolflareProvider(walletName: string | undefined): SolflareProvider | null {
  if (typeof window === "undefined") return null;
  const name = walletName?.toLowerCase() ?? "";
  // If we know the wallet name and it's not Solflare, skip.
  if (name && !name.includes("solflare")) return null;
  const w = window as unknown as { solflare?: SolflareProvider };
  const provider = w.solflare;
  if (!provider) return null;
  // Accept if isSolflare flag is set, or if name says Solflare and provider has sign methods.
  const looksLikeSolflare = provider.isSolflare === true || name.includes("solflare");
  if (!looksLikeSolflare) return null;
  if (typeof provider.signTransaction !== "function" && typeof provider.signAllTransactions !== "function") return null;
  return provider;
}

async function signWithSolflareProvider(
  provider: SolflareProvider,
  wireBytes: Uint8Array[],
): Promise<Uint8Array[]> {
  // Solflare direct provider expects web3.js v1 Transaction/VersionedTransaction objects.
  const web3 = await import("@solana/web3.js");
  const VersionedTransaction = web3.VersionedTransaction;
  const decoded = wireBytes.map((b) => VersionedTransaction.deserialize(Uint8Array.from(b)));

  if (decoded.length === 1) {
    if (typeof provider.signTransaction !== "function") {
      throw new Error("Solflare provider no expone signTransaction.");
    }
    const signed = await provider.signTransaction(decoded[0]);
    const serialized = (signed as { serialize(): Uint8Array }).serialize();
    return [Uint8Array.from(serialized)];
  }

  if (typeof provider.signAllTransactions === "function") {
    const signedAll = await provider.signAllTransactions(decoded);
    return signedAll.map((s) => Uint8Array.from((s as { serialize(): Uint8Array }).serialize()));
  }
  // Fallback: sign one by one
  if (typeof provider.signTransaction !== "function") {
    throw new Error("Solflare provider no expone métodos de firma.");
  }
  const out: Uint8Array[] = [];
  for (const tx of decoded) {
    const signed = await provider.signTransaction(tx);
    out.push(Uint8Array.from((signed as { serialize(): Uint8Array }).serialize()));
  }
  return out;
}

function isChainMismatchError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /network mismatch|wrong network|mainnet|devnet.*mainnet|chain/i.test(message);
}

function cloneAccountWithDevnetFirst<T extends object>(account: T): T {
  const clone = Object.create(Object.getPrototypeOf(account));
  for (const key of Reflect.ownKeys(account)) {
    const desc = Object.getOwnPropertyDescriptor(account, key);
    if (desc) Object.defineProperty(clone, key, desc);
  }
  const chains = (account as { chains?: readonly string[] }).chains ?? [];
  const reordered = ["solana:devnet", ...chains.filter((c) => c !== "solana:devnet")];
  Object.defineProperty(clone, "chains", {
    value: Object.freeze(reordered),
    writable: true,
    enumerable: true,
    configurable: true,
  });
  return clone as T;
}

export function createDevnetFirstSigner(
  uiWalletAccount: unknown,
  fallbackSigner?: TransactionSigner<string>,
  walletName?: string,
): TransactionSigner<string> | null {
  try {
    const account = uiWalletAccount as {
      address: string;
      chains?: readonly string[];
      features: readonly string[];
    };
    if (!account?.chains?.includes("solana:devnet")) return null;
    if (account.chains[0] === "solana:devnet") return null;
    if (!account.features?.includes(SolanaSignTransaction)) return null;

    const signTransactionFeature = getWalletAccountFeature(
      uiWalletAccount as never,
      SolanaSignTransaction as never,
    ) as unknown as { signTransaction: (...inputs: unknown[]) => Promise<readonly { signedTransaction: Uint8Array }[]> };
    const underlyingAccount = getWalletAccountForUiWalletAccount(uiWalletAccount as never);
    const clonedAccount = cloneAccountWithDevnetFirst(underlyingAccount);
    const transactionCodec = getTransactionCodec();
    const signerAddress = address(account.address);
    const solflareProvider = getSolflareProvider(walletName);

    return Object.freeze({
      address: signerAddress,
      async modifyAndSignTransactions(transactions: readonly unknown[], config: { abortSignal?: AbortSignal; minContextSlot?: bigint } = {}) {
        const { abortSignal, ...options } = config;
        abortSignal?.throwIfAborted();
        if (transactions.length === 0) return transactions;

        const wireBytes = transactions.map((transaction) => Uint8Array.from(transactionCodec.encode(transaction as never)));

        async function signViaSolflareDirect(): Promise<Uint8Array[]> {
          if (!solflareProvider) throw new Error("Proveedor Solflare no disponible.");
          return signWithSolflareProvider(solflareProvider, wireBytes);
        }

        async function signViaWalletStandard(useCloned: boolean): Promise<Uint8Array[]> {
          const acct = useCloned ? clonedAccount : underlyingAccount;
          const inputs = wireBytes.map((b) => ({
            account: acct,
            chain: "solana:devnet" as const,
            transaction: b,
            ...(options?.minContextSlot != null
              ? { options: { minContextSlot: Number(options.minContextSlot) } }
              : null),
          }));
          const outputs = await getAbortablePromise(
            signTransactionFeature.signTransaction(...inputs),
            abortSignal,
          );
          return outputs.map((o) => Uint8Array.from(o.signedTransaction));
        }

        async function signViaFallbackSigner(): Promise<Uint8Array[]> {
          if (!fallbackSigner) throw new Error("No hay signer de respaldo.");
          const fallback = fallbackSigner as unknown as {
            modifyAndSignTransactions?: (txs: readonly unknown[], cfg?: unknown) => Promise<readonly unknown[]>;
            signTransactions?: (txs: readonly unknown[]) => Promise<readonly unknown[]>;
          };
          if (fallback.modifyAndSignTransactions) {
            const signed = await fallback.modifyAndSignTransactions(transactions, config);
            return signed.map((tx) => Uint8Array.from(transactionCodec.encode(tx as never)));
          }
          if (fallback.signTransactions) {
            const signed = await fallback.signTransactions(transactions);
            return signed.map((tx) => Uint8Array.from(transactionCodec.encode(tx as never)));
          }
          throw new Error("El signer de respaldo no soporta firma de transacciones.");
        }

        function isUserRejection(error: unknown): boolean {
          const msg = error instanceof Error ? error.message : String(error);
          return /reject|cancel|denied|declined|abort/i.test(msg);
        }

        let signedWireBytes: Uint8Array[];
        const errors: string[] = [];

        if (solflareProvider) {
          // Solflare direct provider bypasses WS chain/account checks.
          try {
            signedWireBytes = await signWithSolflareProvider(solflareProvider, wireBytes);
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            errors.push(`solflare-direct: ${msg}`);
            console.warn("Firma directa Solflare falló:", msg);
            // Do not cascade on user rejection - avoid multiple popups.
            if (isUserRejection(err)) {
              throw new Error(`Firma cancelada en Solflare. [${errors.join(" || ")}]`);
            }
            // Try WS with real account, then fallback signer.
            try {
              signedWireBytes = await signViaWalletStandard(false);
            } catch (err2) {
              const msg2 = err2 instanceof Error ? err2.message : String(err2);
              errors.push(`ws-real: ${msg2}`);
              console.warn("WS cuenta real falló:", msg2);
              if (isUserRejection(err2)) {
                throw new Error(`Firma cancelada en Solflare. [${errors.join(" || ")}]`);
              }
              try {
                signedWireBytes = await signViaFallbackSigner();
              } catch (err3) {
                const msg3 = err3 instanceof Error ? err3.message : String(err3);
                errors.push(`fallback: ${msg3}`);
                if (isUserRejection(err3)) {
                  throw new Error(`Firma cancelada en Solflare. [${errors.join(" || ")}]`);
                }
                throw new Error(`Solflare no pudo firmar la transacción devnet. [${errors.join(" || ")}]`);
              }
            }
          }
        } else {
          try {
            signedWireBytes = await signViaWalletStandard(true);
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            errors.push(`ws-cloned: ${msg}`);
            const shouldFallback = /invalid account/i.test(msg) || isChainMismatchError(err);
            if (shouldFallback && !isUserRejection(err)) {
              try {
                signedWireBytes = await signViaFallbackSigner();
              } catch (err2) {
                const msg2 = err2 instanceof Error ? err2.message : String(err2);
                errors.push(`fallback: ${msg2}`);
                throw new Error(`No se pudo firmar la transacción devnet. [${errors.join(" || ")}]`);
              }
            } else {
              throw err;
            }
          }
        }

        const results = await getAbortablePromise(
          Promise.all(
            signedWireBytes.map(async (signedTransaction, index) => {
              const decodedSignedTransaction = transactionCodec.decode(signedTransaction) as unknown as Record<string, unknown> & { messageBytes: Uint8Array };
              assertIsTransactionWithinSizeLimit(decodedSignedTransaction as never);
              const inputTransaction = transactions[index] as { messageBytes?: Uint8Array; lifetimeConstraint?: unknown } | undefined;
              const existingLifetime = inputTransaction && "lifetimeConstraint" in inputTransaction
                ? (inputTransaction as { lifetimeConstraint?: unknown }).lifetimeConstraint
                : undefined;
              if (
                existingLifetime &&
                inputTransaction?.messageBytes &&
                bytesEqual(decodedSignedTransaction.messageBytes, inputTransaction.messageBytes)
              ) {
                return Object.freeze({
                  ...decodedSignedTransaction,
                  lifetimeConstraint: existingLifetime,
                });
              }
              const compiledTransactionMessage = getCompiledTransactionMessageDecoder().decode(
                decodedSignedTransaction.messageBytes,
              ) as { lifetimeToken?: string };
              if (existingLifetime && compiledTransactionMessage.lifetimeToken) {
                const currentToken = typeof existingLifetime === "object" && existingLifetime !== null && "blockhash" in existingLifetime
                  ? (existingLifetime as { blockhash: string }).blockhash
                  : typeof existingLifetime === "object" && existingLifetime !== null && "nonce" in existingLifetime
                    ? (existingLifetime as { nonce: string }).nonce
                    : undefined;
                if (currentToken === compiledTransactionMessage.lifetimeToken) {
                  return Object.freeze({
                    ...decodedSignedTransaction,
                    lifetimeConstraint: existingLifetime,
                  });
                }
              }
              const lifetimeConstraint = await getTransactionLifetimeConstraintFromCompiledTransactionMessage(
                compiledTransactionMessage as never,
              );
              return Object.freeze({
                ...decodedSignedTransaction,
                lifetimeConstraint,
              });
            }),
          ),
          abortSignal,
        );
        return results;
      },
    }) as unknown as TransactionSigner<string>;
  } catch (error) {
    console.warn("No se pudo crear signer devnet-first:", error);
    return null;
  }
}
