"use client";

import { useCluster } from "./cluster-context";
import type { ClusterMoniker } from "../lib/solana-client";

const CLUSTER_COLORS: Record<ClusterMoniker, string> = {
  mainnet: "#22c55e",
  devnet: "#3b82f6",
  testnet: "#eab308",
  localnet: "#a3a3a3",
};

export function ClusterSelect() {
  const { cluster } = useCluster();

  return (
    <div
      className="flex items-center gap-2 rounded-lg border border-border-low bg-card px-3 py-2 text-xs font-medium"
      title="La red se detecta desde el RPC declarado en la blockchain"
      aria-label={`Red activa: ${cluster}`}
    >
      <span
        className="h-2 w-2 rounded-full"
        style={{ backgroundColor: CLUSTER_COLORS[cluster] }}
      />
      {cluster}
    </div>
  );
}
