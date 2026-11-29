"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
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
  cluster: ClusterMoniker;
  setCluster: (cluster: ClusterMoniker) => void;
  getExplorerUrl: (path: string) => string;
};

const ClusterContext = createContext<ClusterContextValue | null>(null);

export { CLUSTERS };

export function ClusterProvider({ children }: { children: ReactNode }) {
  const [cluster, setClusterState] = useState<ClusterMoniker>(() =>
    clusterFromRpcUrl(getDeclaredRpcUrl())
  );
  // El cluster puede ser fijado explícitamente por una sesión on-chain o por
  // el usuario; en ese caso no debe ser sobrescrito por la detección inicial.
  const clusterOverridden = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    void resolveDeclaredCluster(controller.signal).then((detected) => {
      if (clusterOverridden.current) return;
      setClusterState((current) => (current === detected ? current : detected));
    });
    return () => controller.abort();
  }, []);

  const setCluster = useCallback((next: ClusterMoniker) => {
    clusterOverridden.current = true;
    setClusterState(next);
  }, []);

  const explorerUrl = useCallback(
    (path: string) => getExplorerUrl(path, cluster),
    [cluster]
  );

  return (
    <ClusterContext.Provider
      value={{ cluster, setCluster, getExplorerUrl: explorerUrl }}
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
