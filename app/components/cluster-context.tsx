"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import type { ClusterMoniker } from "../lib/solana-client";
import {
  CLUSTERS,
  clusterFromRpcUrl,
  getDeclaredRpcUrl,
  resolveDeclaredCluster,
} from "../lib/solana-client";
import { getExplorerUrl } from "../lib/explorer";

type ClusterContextValue = {
  /** Red efectiva: override de sesión on-chain o red declarada por RPC. */
  cluster: ClusterMoniker;
  /** Red declarada por el RPC/blockchain configurado. */
  declaredCluster: ClusterMoniker;
  /** Fija un override temporal (p. ej. sesión Blink con cluster propio). */
  setCluster: (cluster: ClusterMoniker) => void;
  /** Limpia el override y vuelve a la red declarada por RPC/blockchain. */
  clearCluster: () => void;
  getExplorerUrl: (path: string) => string;
};

const ClusterContext = createContext<ClusterContextValue | null>(null);

export { CLUSTERS };

export function ClusterProvider({ children }: { children: ReactNode }) {
  const initial = clusterFromRpcUrl(getDeclaredRpcUrl());
  const [declaredCluster, setDeclaredCluster] = useState<ClusterMoniker>(initial);
  const [overrideCluster, setOverrideCluster] = useState<ClusterMoniker | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void resolveDeclaredCluster(controller.signal).then((detected) => {
      setDeclaredCluster((current) => (current === detected ? current : detected));
    });
    return () => controller.abort();
  }, []);

  const setCluster = useCallback((next: ClusterMoniker) => {
    setOverrideCluster(next);
  }, []);

  const clearCluster = useCallback(() => {
    setOverrideCluster(null);
  }, []);

  const cluster = overrideCluster ?? declaredCluster;

  const explorerUrl = useCallback(
    (path: string) => getExplorerUrl(path, cluster),
    [cluster]
  );

  return (
    <ClusterContext.Provider
      value={{ cluster, declaredCluster, setCluster, clearCluster, getExplorerUrl: explorerUrl }}
    >
      {children}
    </ClusterContext.Provider>
  );
}

export function useCluster() {
  const ctx = useContext(ClusterContext);
  if (!ctx) throw new Error("useCluster must be used within ClusterProvider");
  return ctx;
}
