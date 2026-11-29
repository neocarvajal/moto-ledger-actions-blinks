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

const CLUSTER_URLS: Record<ClusterMoniker, string> = {
  devnet: "https://api.devnet.solana.com",
  testnet: "https://api.testnet.solana.com",
  mainnet: "https://api.mainnet-beta.solana.com",
  localnet: "http://localhost:8899",
};

const WS_URLS: Record<ClusterMoniker, string> = {
  devnet: "wss://api.devnet.solana.com",
  testnet: "wss://api.testnet.solana.com",
  mainnet: "wss://api.mainnet-beta.solana.com",
  localnet: "ws://localhost:8900",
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

export function createAppClient(
  cluster: ClusterMoniker,
  urls?: RpcUrlOverrides
) {
  const configuredRpcUrl = process.env.NEXT_PUBLIC_SOLANA_RPC_URL;
  const configuredWsUrl = process.env.NEXT_PUBLIC_SOLANA_WS_URL;
  return createClient()
    .use(walletSigner({ chain: WALLET_CHAINS[cluster] }))
    .use(
      solanaRpc({
        rpcUrl: urls?.rpcUrl ?? configuredRpcUrl ?? CLUSTER_URLS[cluster],
        rpcSubscriptionsUrl: urls?.rpcSubscriptionsUrl ?? configuredWsUrl ?? WS_URLS[cluster],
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
