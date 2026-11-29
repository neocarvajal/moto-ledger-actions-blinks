"use client";

import { useEffect, useState, type ReactNode } from "react";

let registration: Promise<void> | null = null;

function ensureMobileWalletAdapterRegistered(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (registration) return registration;

  registration = import("@solana-mobile/wallet-standard-mobile")
    .then(
      ({
        createDefaultAuthorizationCache,
        createDefaultChainSelector,
        createDefaultWalletNotFoundHandler,
        registerMwa,
      }) => {
        registerMwa({
          appIdentity: {
            name: "MotoLedger",
            uri: window.location.origin,
            icon: new URL("/icon.svg", window.location.origin).toString(),
          },
          authorizationCache: createDefaultAuthorizationCache(),
          chains: [
            "solana:devnet",
            "solana:testnet",
            "solana:mainnet",
          ] as const,
          chainSelector: createDefaultChainSelector(),
          onWalletNotFound: createDefaultWalletNotFoundHandler(),
        });
      },
    )
    .catch((error: unknown) => {
      registration = null;
      console.warn("No se pudo registrar Mobile Wallet Adapter:", error);
    });

  return registration;
}

export function MobileWalletAdapterRegistration({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    void ensureMobileWalletAdapterRegistered().finally(() => {
      if (active) setReady(true);
    });
    return () => { active = false; };
  }, []);

  return ready ? <>{children}</> : null;
}
