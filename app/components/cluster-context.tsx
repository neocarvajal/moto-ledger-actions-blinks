"use client";

import {
  createContext,
  useCallback,
  useContext,
  type ReactNode,
} from "react";
import type { ClusterMoniker } from "../lib/solana-client";
import { CLUSTERS } from "../lib/solana-client";
import { getExplorerUrl } from "../lib/explorer";

type ClusterContextValue = {
  /** La dapp opera solo en devnet. */
  cluster: ClusterMoniker;
  /** Red declarada por RPC/blockchain; siempre devnet en esta dapp. */
  declaredCluster: ClusterMoniker;
  /** No-op: la dapp no permite cambiar de red. */
  setCluster: (cluster: ClusterMoniker) => void;
  /** No-op: la dapp no permite cambiar de red. */
  clearCluster: () => void;
  getExplorerUrl: (path: string) => string;
};

const ClusterContext = createContext<ClusterContextValue | null>(null);

const DEVNET: ClusterMoniker = "devnet";

const STATIC_VALUE: ClusterContextValue = {
  cluster: DEVNET,
  declaredCluster: DEVNET,
  setCluster: () => {},
  clearCluster: () => {},
  getExplorerUrl: (path: string) => getExplorerUrl(path, DEVNET),
};

export { CLUSTERS };

export function ClusterProvider({ children }: { children: ReactNode }) {
  const explorerUrl = useCallback(
    (path: string) => getExplorerUrl(path, DEVNET),
    []
  );
  const value = STATIC_VALUE.getExplorerUrl === explorerUrl ? STATIC_VALUE : { ...STATIC_VALUE, getExplorerUrl: explorerUrl };
  return (
    <ClusterContext.Provider value={value}>
      {children}
    </ClusterContext.Provider>
  );
}

export function useCluster() {
  const ctx = useContext(ClusterContext);
  if (!ctx) throw new Error("useCluster must be used within ClusterProvider");
  return ctx;
}
