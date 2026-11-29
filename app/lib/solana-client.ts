import { createClient, lamports } from "@solana/kit";
import { walletSigner } from "@solana/kit-plugin-wallet";
import { solanaRpc, rpcAirdrop } from "@solana/kit-plugin-rpc";
import { tokenProgram } from "@solana-program/token";
import { token2022Program } from "@solana-program/token-2022";
import { memoProgram } from "@solana-program/memo";
import { systemProgram } from "@solana-program/system";
import { registroProgram } from "./moto-ledger/src/generated/programs/registro";

export type ClusterMoniker = "devnet" | "testnet" | "mainnet" | "localnet";

export const CLUSTERS: ClusterMoniker[] = [
  "devnet",
  "testnet",
  "mainnet",
  "localnet",
];

export const CLUSTER_URLS: Record<ClusterMoniker, string> = {
  devnet: "https://api.devnet.solana.com",
  testnet: "https://api.testnet.solana.com",
  mainnet: "https://api.mainnet-beta.solana.com",
  localnet: "http://localhost:8899",
};

export const WS_URLS: Record<ClusterMoniker, string> = {
  devnet: "wss://api.devnet.solana.com",
  testnet: "wss://api.testnet.solana.com",
  mainnet: "wss://api.mainnet-beta.solana.com",
  localnet: "ws://localhost:8900",
};

const GENESIS_HASHES: Record<Exclude<ClusterMoniker, "localnet">, string> = {
  devnet: "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG",
  testnet: "4uhcVJyU9pJkvQyS88uRDiswHXSCkY3zQawwpjk2NsNY",
  mainnet: "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d",
};

const WALLET_CHAINS: Record<ClusterMoniker, `solana:${string}`> = {
  devnet: "solana:devnet",
  testnet: "solana:testnet",
  mainnet: "solana:mainnet",
  localnet: "solana:devnet",
};

export type RpcUrlOverrides = {
  rpcUrl: string;
  rpcSubscriptionsUrl: string;
};

export function getDeclaredRpcUrl(): string {
  return process.env.NEXT_PUBLIC_SOLANA_RPC_URL ?? CLUSTER_URLS.devnet;
}

export function getDeclaredWsUrl(): string {
  return process.env.NEXT_PUBLIC_SOLANA_WS_URL ?? WS_URLS.devnet;
}

/** Cluster inferido del endpoint declarado, usado como valor inicial y fallback. */
export function clusterFromRpcUrl(url: string): ClusterMoniker {
  const value = url.trim().toLowerCase();
  if (/(^|\/\/)(localhost|127\.0\.0\.1|0\.0\.0\.0)(:|\/|$)/.test(value) || value.includes("[::1]")) {
    return "localnet";
  }
  if (value.includes("testnet")) return "testnet";
  if (value.includes("mainnet")) return "mainnet";
  return "devnet";
}

/** Cluster real confirmado por el genesis hash devuelto por el RPC. */
export function clusterFromGenesisHash(hash: string | null | undefined): ClusterMoniker | null {
  if (!hash) return null;
  const entry = (Object.entries(GENESIS_HASHES) as [Exclude<ClusterMoniker, "localnet">, string][])
    .find(([, expected]) => expected === hash);
  return entry?.[0] ?? null;
}

/**
 * La blockchain es la fuente de la verdad: preguntamos el genesis hash al RPC
 * declarado. Si no responde, conservamos la inferencia del endpoint.
 */
export async function resolveDeclaredCluster(signal?: AbortSignal): Promise<ClusterMoniker> {
  const rpcUrl = getDeclaredRpcUrl();
  const fallback = clusterFromRpcUrl(rpcUrl);
  try {
    const response = await fetch(rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getGenesisHash", params: [] }),
      cache: "no-store",
      signal,
    });
    if (!response.ok) return fallback;
    const payload = await response.json() as { result?: string; error?: unknown };
    return clusterFromGenesisHash(payload.result) ?? fallback;
  } catch {
    return fallback;
  }
}

function rpcUrlForCluster(cluster: ClusterMoniker, urls?: RpcUrlOverrides): string {
  if (urls?.rpcUrl) return urls.rpcUrl;
  const configured = process.env.NEXT_PUBLIC_SOLANA_RPC_URL;
  return configured && clusterFromRpcUrl(configured) === cluster
    ? configured
    : CLUSTER_URLS[cluster];
}

function wsUrlForCluster(cluster: ClusterMoniker, urls?: RpcUrlOverrides): string {
  if (urls?.rpcSubscriptionsUrl) return urls.rpcSubscriptionsUrl;
  const configured = process.env.NEXT_PUBLIC_SOLANA_WS_URL;
  return configured && clusterFromRpcUrl(configured) === cluster
    ? configured
    : WS_URLS[cluster];
}

export function createAppClient(
  cluster: ClusterMoniker,
  urls?: RpcUrlOverrides
) {
  return createClient()
    .use(walletSigner({ chain: WALLET_CHAINS[cluster] }))
    .use(
      solanaRpc({
        rpcUrl: rpcUrlForCluster(cluster, urls),
        rpcSubscriptionsUrl: wsUrlForCluster(cluster, urls),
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
