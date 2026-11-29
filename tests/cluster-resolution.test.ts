import { describe, expect, it } from "vitest";
import {
  clusterFromGenesisHash,
  clusterFromRpcUrl,
  getDeclaredRpcUrl,
} from "../app/lib/solana-client";

describe("resolución de red devnet-only", () => {
  it("fuerza devnet independientemente del RPC declarado", () => {
    expect(clusterFromRpcUrl("https://devnet.helius-rpc.com/?api-key=test")).toBe("devnet");
    expect(clusterFromRpcUrl("https://api.testnet.solana.com")).toBe("devnet");
    expect(clusterFromRpcUrl("https://api.mainnet-beta.solana.com")).toBe("devnet");
    expect(clusterFromRpcUrl("http://127.0.0.1:8899")).toBe("devnet");
  });

  it("confirma devnet ante cualquier genesis hash", () => {
    expect(clusterFromGenesisHash("EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG")).toBe("devnet");
    expect(clusterFromGenesisHash("5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d")).toBe("devnet");
    expect(clusterFromGenesisHash("desconocido")).toBe("devnet");
    expect(clusterFromGenesisHash(null)).toBe("devnet");
  });

  it("usa solo RPC devnet declarado o público de devnet", () => {
    const rpcUrl = getDeclaredRpcUrl();
    expect(rpcUrl.includes("devnet") || rpcUrl === "https://api.devnet.solana.com").toBe(true);
  });
});
