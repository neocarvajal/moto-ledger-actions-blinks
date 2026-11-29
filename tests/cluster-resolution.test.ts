import { describe, expect, it } from "vitest";
import {
  clusterFromGenesisHash,
  clusterFromRpcUrl,
} from "../app/lib/solana-client";

describe("resolución de red declarada", () => {
  it("infiere el cluster desde el RPC declarado", () => {
    expect(clusterFromRpcUrl("https://devnet.helius-rpc.com/?api-key=test")).toBe("devnet");
    expect(clusterFromRpcUrl("https://api.testnet.solana.com")).toBe("testnet");
    expect(clusterFromRpcUrl("https://api.mainnet-beta.solana.com")).toBe("mainnet");
    expect(clusterFromRpcUrl("http://127.0.0.1:8899")).toBe("localnet");
  });

  it("confirma el cluster con el genesis hash de la blockchain", () => {
    expect(clusterFromGenesisHash("EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG")).toBe("devnet");
    expect(clusterFromGenesisHash("5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d")).toBe("mainnet");
    expect(clusterFromGenesisHash("4uhcVJyU9pJkvQyS88uRDiswHXSCkY3zQawwpjk2NsNY")).toBe("testnet");
    expect(clusterFromGenesisHash("desconocido")).toBeNull();
  });
});
