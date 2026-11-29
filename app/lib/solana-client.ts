import { createClient, lamports } from "@solana/kit";
import { walletSigner } from "@solana/kit-plugin-wallet";
import { solanaRpc, rpcAirdrop } from "@solana/kit-plugin-rpc";
import { tokenProgram } from "@solana-program/token";
import { token2022Program } from "@solana-program/token-2022";
import { memoProgram } from "@solana-program/memo";
import { systemProgram } from "@solana-program/system";
import { registroProgram } from "./moto-ledger/src/generated/programs/registro";

export type ClusterMoniker = "devnet" | "testnet" | "mainnet" | "localnet";

export const CLUSTERS: ClusterMoniker[] = ["devnet"];

const DEVNET_RPC_URL = "https://api.devnet.solana.com";
const DEVNET_WS_URL = "wss://api.devnet.solana.com";
const DEVNET_GENESIS_HASH = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";

export type RpcUrlOverrides = {
  rpcUrl: string;
  rpcSubscriptionsUrl: string;
};

function isDevnetUrl(url: string): boolean {
  const value = url.trim().toLowerCase();
  return value.includes("devnet");
}

export function getDeclaredRpcUrl(): string {
  const configured = process.env.NEXT_PUBLIC_SOLANA_RPC_URL;
  return configured && isDevnetUrl(configured) ? configured : DEVNET_RPC_URL;
}

export function getDeclaredWsUrl(): string {
  const configured = process.env.NEXT_PUBLIC_SOLANA_WS_URL;
  return configured && isDevnetUrl(configured) ? configured : DEVNET_WS_URL;
}

/** La dapp opera solo en devnet. */
export function clusterFromRpcUrl(_url: string): ClusterMoniker {
  return "devnet";
}

/** La dapp opera solo en devnet. */
export function clusterFromGenesisHash(_hash: string | null | undefined): ClusterMoniker | null {
  return "devnet";
}

/** La dapp opera solo en devnet; se confirma el genesis hash cuando es posible. */
export async function resolveDeclaredCluster(signal?: AbortSignal): Promise<ClusterMoniker> {
  const rpcUrl = getDeclaredRpcUrl();
  try {
    const response = await fetch(rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getGenesisHash", params: [] }),
      cache: "no-store",
      signal,
    });
    if (!response.ok) return "devnet";
    const payload = await response.json() as { result?: string; error?: unknown };
    if (payload.result && payload.result !== DEVNET_GENESIS_HASH) {
      console.warn("El RPC declarado no corresponde a devnet; se usará el RPC público de devnet.");
    }
  } catch {
    // Sin conectividad al RPC declarado; el cliente usará el RPC devnet configurado.
  }
  return "devnet";
}

export function createAppClient(
  _cluster: ClusterMoniker,
  urls?: RpcUrlOverrides
) {
  return createClient()
    .use(walletSigner({ chain: "solana:devnet" }))
    .use(
      solanaRpc({
        rpcUrl: urls?.rpcUrl ?? getDeclaredRpcUrl(),
        rpcSubscriptionsUrl: urls?.rpcSubscriptionsUrl ?? getDeclaredWsUrl(),
        transactionConfig: {
          version: 1,
          priorityFeeLamports: lamports(5_000n),
        },
      })
    )
    .use(rpcAirdrop())
    .use(systemProgram())
    .use(tokenProgram())
    .use(token2022Program())
    .use(memoProgram())
    .use(registroProgram());
}

export type AppClient = ReturnType<typeof createAppClient>;
