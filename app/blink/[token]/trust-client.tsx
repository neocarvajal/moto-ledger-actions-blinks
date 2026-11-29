"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useConnectedWallet, useConnect, useDisconnect, useWallets } from "@solana/kit-plugin-wallet/react";
import { useAppClient } from "../../lib/client-provider";
import { useCluster } from "../../components/cluster-context";

type PublicData = {
  type: "action";
  title: string;
  description: string;
  disabled?: boolean;
  cluster: "devnet" | "testnet" | "mainnet" | "localnet";
};

type TrustData = {
  dealership: { name: string; account: string; owner: string };
  customer: { name: string; idMasked: string; wallet: string };
  redemption: {
    service: string;
    motorcycle: string;
    points: string;
    mileageKm: string;
    mint: string;
    cluster: string;
    expiresAt: number;
    services: { id: number; nombre: string; descripcion: string; puntos: string }[];
    availableServiceIds: number[];
    selectedServiceId: number | null;
    pointsBalance: string;
  };
};

function shortAddress(value: string) {
  return value.length > 18 ? `${value.slice(0, 8)}…${value.slice(-7)}` : value;
}

function explorerAddress(value: string, cluster: string) {
  const selected = cluster === "mainnet" ? "mainnet-beta" : cluster;
  return `https://explorer.solana.com/address/${value}?cluster=${selected}`;
}

function encodeBase64(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function BlinkTrustClient({ token }: { token: string }) {
  const router = useRouter();
  const redirectedRef = useRef(false);
  const client = useAppClient();
  const { cluster, setCluster, clearCluster } = useCluster();
  const wallets = useWallets(client);
  const connected = useConnectedWallet(client);
  const { dispatchAsync: connect, isRunning: connecting } = useConnect(client);
  const { dispatchAsync: disconnect, isRunning: disconnecting } = useDisconnect(client);
  const [data, setData] = useState<PublicData | null>(null);
  const [trust, setTrust] = useState<TrustData | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [verifiedWalletAddress, setVerifiedWalletAddress] = useState<string | null>(null);
  const [selectedServiceId, setSelectedServiceId] = useState<number | null>(null);
  const [selectingServiceId, setSelectingServiceId] = useState<number | null>(null);
  const [sessionStatus, setSessionStatus] = useState<string | null>(null);
  const [connectRequested, setConnectRequested] = useState(false);
  const verificationRef = useRef<string | null>(null);
  const dataCluster = data?.cluster;

  useEffect(() => {
    let active = true;
    void fetch(`/api/actions/blink-redemption/${token}`, { cache: "no-store" })
      .then(async (response) => {
        const payload = await response.json() as PublicData & { error?: string };
        if (!response.ok) throw new Error(payload.error ?? "No se pudo verificar la solicitud.");
        if (active) setData(payload);
      })
      .catch((cause) => {
        if (active) setError(cause instanceof Error ? cause.message : "No se pudo verificar la solicitud.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [token]);

  useEffect(() => {
    if (dataCluster && dataCluster !== cluster) setCluster(dataCluster);
    return () => { clearCluster(); };
  }, [dataCluster, cluster, setCluster, clearCluster]);

  useEffect(() => {
    if (!data?.disabled) return;
    let active = true;
    const refresh = async () => {
      try {
        const response = await fetch(`/api/actions/blink-redemption/${token}`, { cache: "no-store" });
        const payload = await response.json() as PublicData & { error?: string };
        if (response.ok && active) {
          setData((current) => current && current.disabled === payload.disabled && current.cluster === payload.cluster
            ? current
            : payload);
        }
      } catch {
        // Keep the public view available; the session may still be preparing.
      }
    };
    const timer = window.setInterval(() => { void refresh(); }, 2_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [data?.disabled, token]);

  const connectedAddress = connected?.account.address;

  useEffect(() => {
    if (!connectedAddress) {
      verificationRef.current = null;
      return;
    }
    if (!dataCluster || cluster !== dataCluster || verificationRef.current === connectedAddress) return;

    let active = true;
    setVerifying(true);
    setError(null);

    void (async () => {
      try {
        const challengeResponse = await fetch(
          `/api/actions/blink-redemption/${token}/verify/challenge`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            cache: "no-store",
            body: JSON.stringify({ account: connectedAddress }),
          },
        );
        const challenge = await challengeResponse.json() as { message?: string; error?: string };
        if (!challengeResponse.ok || !challenge.message) {
          throw new Error(challenge.error ?? "Esta wallet no está vinculada al cliente de la solicitud.");
        }

        const signature = await client.wallet.signMessage(
          new TextEncoder().encode(challenge.message),
        );
        if (!signature) throw new Error("La wallet no devolvió la firma de verificación.");

        const verifyResponse = await fetch(
          `/api/actions/blink-redemption/${token}/verify`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            cache: "no-store",
            body: JSON.stringify({
              account: connectedAddress,
              signature: encodeBase64(signature),
            }),
          },
        );
        const verified = await verifyResponse.json() as { verified?: boolean; accessToken?: string; trust?: TrustData; error?: string };
        if (!verifyResponse.ok || !verified.verified || !verified.trust || !verified.accessToken) {
          throw new Error(verified.error ?? "No se pudo verificar la propiedad de la wallet.");
        }
        if (active) {
          verificationRef.current = connectedAddress;
          setAccessToken(verified.accessToken);
          setTrust(verified.trust);
          setSelectedServiceId(verified.trust.redemption.selectedServiceId);
          setVerifiedWalletAddress(connectedAddress);
        }
      } catch (cause) {
        if (active) {
          setError(cause instanceof Error ? cause.message : "No se pudo verificar la wallet.");
          verificationRef.current = null;
        }
      } finally {
        if (active) setVerifying(false);
      }
    })();

    return () => {
      active = false;
      if (verificationRef.current !== connectedAddress) verificationRef.current = null;
    };
  }, [connectedAddress, dataCluster, cluster, token, client, connectRequested]);

  useEffect(() => {
    if (!connected) setConnectRequested(false);
  }, [connected]);

  useEffect(() => {
    if (sessionStatus === "waiting_customer_signature" && !redirectedRef.current) {
      redirectedRef.current = true;
      const proof = accessToken ? `?proof=${encodeURIComponent(accessToken)}` : "";
      router.push(`/firmar-blink/${token}${proof}`);
    }
  }, [sessionStatus, router, token, accessToken]);

  useEffect(() => {
    if (!accessToken || selectedServiceId === null) return;
    if (sessionStatus === "waiting_customer_signature" || sessionStatus === "signed" || sessionStatus === "completed") return;
    let active = true;
    const poll = window.setInterval(async () => {
      try {
        const response = await fetch(`/api/blink-redemption/${token}`, {
          cache: "no-store",
          headers: { "x-wallet-verification": accessToken },
        });
        if (!response.ok) return;
        const payload = await response.json() as { status?: string };
        if (active && payload.status) setSessionStatus(payload.status);
      } catch { /* ignore transient polling errors */ }
    }, 2000);
    void (async () => {
      try {
        const response = await fetch(`/api/blink-redemption/${token}`, {
          cache: "no-store",
          headers: { "x-wallet-verification": accessToken },
        });
        if (!response.ok) return;
        const payload = await response.json() as { status?: string };
        if (active && payload.status) setSessionStatus(payload.status);
      } catch { /* ignore */ }
    })();
    return () => { active = false; window.clearInterval(poll); };
  }, [accessToken, selectedServiceId, sessionStatus, token]);

  const selectService = async (serviceId: number) => {
    if (!accessToken || !connectedAddress || selectingServiceId !== null || selectedServiceId !== null) return;
    setSelectingServiceId(serviceId);
    setError(null);
    try {
      const response = await fetch(`/api/blink-redemption/${token}/select`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-wallet-verification": accessToken },
        cache: "no-store",
        body: JSON.stringify({ walletAddress: connectedAddress, serviceId }),
      });
      const payload = await response.json() as { error?: string; status?: string };
      if (!response.ok) throw new Error(payload.error ?? "No se pudo seleccionar el servicio.");
      setSelectedServiceId(serviceId);
      setSessionStatus(payload.status ?? "ready_to_prepare");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo seleccionar el servicio.");
    } finally {
      setSelectingServiceId(null);
    }
  };

  if (loading) {
    return <main className="flex min-h-screen items-center justify-center bg-[#f7f8fa] p-5"><p className="text-sm text-[#68717b]">Verificando la solicitud pública…</p></main>;
  }

  if (!data) {
    return <main className="flex min-h-screen items-center justify-center bg-[#f7f8fa] p-5"><section className="w-full max-w-md rounded-2xl border border-red-100 bg-white p-6 text-sm text-red-700">{error ?? "Solicitud no disponible."}</section></main>;
  }


  return (
    <main className="min-h-screen bg-[#f7f8fa] px-4 py-10">
      <section className="mx-auto w-full max-w-xl rounded-2xl border border-[#e9ebee] bg-white p-6 shadow-sm sm:p-8">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#e60012] text-sm font-black text-white">ML</div>
        <p className="mt-5 text-[9px] font-bold tracking-[0.18em] text-[#e60012]">MOTOLEDGER · TRUST LAYER</p>
        <h1 className="mt-2 text-xl font-bold text-[#252a30]">Verifica tu wallet antes de continuar</h1>
        <p className="mt-2 text-xs leading-relaxed text-[#737b84]">Esta solicitud temporal pertenece a MotoLedger. Los datos del cliente y del canje permanecen protegidos hasta comprobar criptográficamente que la wallet conectada es la vinculada al cliente del concesionario.</p>

        <section className="mt-6 rounded-xl border border-[#e9ebee] p-4">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#f3f5f7] text-[#68717b]">🔒</span>
            <div>
              <p className="text-xs font-bold text-[#252a30]">Detalles privados protegidos</p>
              <p className="mt-1 text-[10px] text-[#68717b]">Cliente, identificación, servicio y puntos no se incluyen en la respuesta pública.</p>
            </div>
          </div>
          <div className="mt-4 flex items-center justify-between text-[10px]">
            <span className="text-[#68717b]">Red Solana</span>
            <strong className="font-semibold text-[#252a30]">{data.cluster}</strong>
          </div>
          <div className="mt-2 flex items-center justify-between text-[10px]">
            <span className="text-[#68717b]">Solicitud</span>
            <strong className="font-semibold text-[#252a30]">Temporal y verificada en servidor</strong>
          </div>
        </section>

        {error && <p role="alert" className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-[11px] leading-relaxed text-amber-900">{error}</p>}

        {!connected || !connectRequested ? (
          <div className="mt-5 space-y-2">
            <p className="text-xs font-semibold text-[#424950]">Conecta la wallet registrada en este concesionario</p>
            {wallets.length === 0 ? (
              <div className="rounded-lg bg-[#f7f8fa] p-3 text-xs leading-relaxed text-[#68717b]">
                <p>No se detectaron wallets. En Android abre este enlace directamente en Chrome (no dentro de la app de Phantom/Solflare) y acepta el permiso de <strong>acceso a la red local</strong>.</p>
                <p className="mt-2">Si Chrome ya lo bloqueó, toca el candado de la barra de direcciones → <strong>Configuración del sitio</strong> → <strong>Acceso a red local</strong> → <strong>Permitir</strong> y vuelve a cargar.</p>
                <button type="button" onClick={() => window.location.reload()} className="mt-3 rounded-lg border border-[#e2e5e8] bg-white px-3 py-2 text-[10px] font-semibold text-[#424950] hover:bg-[#f7f8fa]">Volver a detectar wallets</button>
              </div>
            ) : wallets.map((wallet) => (
              <button key={wallet.name} type="button" disabled={connecting} onClick={() => {
                setConnectRequested(true);
                if (connected && connected.wallet.name === wallet.name) return;
                void connect(wallet).catch((cause) => {
                  setConnectRequested(false);
                  setError(cause instanceof Error ? cause.message : "No se pudo conectar la wallet.");
                });
              }} className="flex w-full cursor-pointer items-center gap-3 rounded-xl border border-[#e2e5e8] px-4 py-3 text-left text-xs font-semibold text-[#424950] hover:border-[#e60012] disabled:opacity-50">
                {wallet.icon && <Image src={wallet.icon} alt="" width={24} height={24} unoptimized className="h-6 w-6 rounded-md" />}
                {wallet.name}
              </button>
            ))}
          </div>
        ) : verifying ? (
          <div className="mt-5 rounded-lg bg-[#f7f8fa] p-4 text-xs text-[#68717b]">Verificando la wallet y comprobando la firma del mensaje…</div>
        ) : trust && accessToken && connectedAddress === verifiedWalletAddress ? (
          <>
            <div className="mt-5 rounded-xl border border-[#bfe8d0] bg-[#f3fbf6] p-3 text-xs font-semibold text-[#168354]">Wallet verificada: los datos corresponden al cliente registrado.</div>
            <div className="mt-4 space-y-4">
              <section className="rounded-xl border border-[#e9ebee] p-4">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-[10px] font-bold tracking-wide text-[#68717b]">CONCESIONARIO VERIFICADO</h2>
                  <span className="rounded-full bg-[#eaf8ef] px-2.5 py-1 text-[9px] font-bold text-[#168354]">On-chain</span>
                </div>
                <p className="mt-2 text-sm font-bold text-[#252a30]">{trust.dealership.name}</p>
                <p className="mt-2 break-all font-mono text-[10px] text-[#68717b]">{trust.dealership.account}</p>
                <a className="mt-2 inline-block text-[10px] font-semibold text-[#d90011] underline" href={explorerAddress(trust.dealership.account, trust.redemption.cluster)} target="_blank" rel="noreferrer">Ver cuenta en Explorer ↗</a>
              </section>
              <section className="rounded-xl border border-[#e9ebee] p-4">
                <h2 className="text-[10px] font-bold tracking-wide text-[#68717b]">CLIENTE Y WALLET VINCULADA</h2>
                <p className="mt-2 text-sm font-bold text-[#252a30]">{trust.customer.name}</p>
                <p className="mt-1 text-[10px] text-[#68717b]">Identificación: {trust.customer.idMasked}</p>
                <p className="mt-3 text-[9px] font-semibold uppercase text-[#9299a1]">Wallet verificada</p>
                <p className="mt-1 break-all font-mono text-[10px] text-[#424950]">{shortAddress(trust.customer.wallet)}</p>
              </section>
              <section className="rounded-xl border border-[#e9ebee] bg-[#fafbfc] p-4">
                <h2 className="text-[10px] font-bold tracking-wide text-[#68717b]">
                  {selectedServiceId === null ? "ELIGE EL SERVICIO A CANJEAR" : "SERVICIO ELEGIDO"}
                </h2>
                {selectedServiceId === null ? (
                  <>
                    <p className="mt-2 text-xs font-semibold text-[#252a30]">Moto asociada: {trust.redemption.motorcycle}</p>
                    <p className="mt-2 text-xs font-bold text-[#168354]">Saldo disponible: {BigInt(trust.redemption.pointsBalance).toLocaleString("es-VE")} puntos</p>
                    <p className="mt-2 text-xs leading-relaxed text-[#68717b]">Elige un servicio para canjear. Luego el concesionario preparará la transacción y podrás firmarla desde esta página.</p>
                    <div className="mt-3 space-y-2">
                      {trust.redemption.services
                        .filter((service) => trust.redemption.availableServiceIds.includes(service.id))
                        .map((service) => (
                          <div key={service.id} className="rounded-lg border border-[#e2e5e8] bg-white p-3">
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-[#252a30]">{service.nombre}</p>
                                {service.descripcion && <p className="mt-1 text-[10px] text-[#68717b]">{service.descripcion}</p>}
                                <p className="mt-2 text-xs font-bold text-[#e60012]">{BigInt(service.puntos).toLocaleString("es-VE")} puntos</p>
                              </div>
                              <button
                                type="button"
                                disabled={selectingServiceId !== null || BigInt(service.puntos) > BigInt(trust.redemption.pointsBalance)}
                                onClick={() => void selectService(service.id)}
                                className="shrink-0 rounded-lg bg-[#e60012] px-3 py-2 text-[10px] font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                {selectingServiceId === service.id
                                  ? "Enviando…"
                                  : BigInt(service.puntos) > BigInt(trust.redemption.pointsBalance)
                                    ? "Puntos insuficientes"
                                    : "Elegir"}
                              </button>
                            </div>
                          </div>
                        ))}
                    </div>
                  </>
                ) : (
                  <>
                    <p className="mt-2 text-sm font-bold text-[#252a30]">
                      {trust.redemption.services.find((service) => service.id === selectedServiceId)?.nombre ?? trust.redemption.service}
                    </p>
                    <p className="mt-1 text-xs font-bold text-[#e60012]">
                      {BigInt(trust.redemption.services.find((service) => service.id === selectedServiceId)?.puntos ?? trust.redemption.points).toLocaleString("es-VE")} puntos
                    </p>
                    <p className="mt-2 text-xs font-semibold text-[#252a30]">Moto asociada: {trust.redemption.motorcycle}</p>
                    <p className="mt-2 text-xs font-bold text-[#168354]">Saldo disponible: {BigInt(trust.redemption.pointsBalance).toLocaleString("es-VE")} puntos</p>
                    <p className="mt-2 text-xs leading-relaxed text-[#68717b]">
                      {sessionStatus === "waiting_customer_signature"
                        ? "La transacción está lista. Revisa los detalles y continúa para firmar."
                        : sessionStatus === "signed" || sessionStatus === "completed"
                          ? "El canje fue firmado o completado."
                          : "Servicio elegido. Espera mientras el concesionario prepara la transacción para tu firma…"}
                    </p>
                  </>
                )}
                <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
                  <div><p className="text-[9px] text-[#9299a1]">Kilometraje registrado</p><p className="mt-1 font-semibold text-[#252a30]">{BigInt(trust.redemption.mileageKm).toLocaleString("es-VE")} km</p></div>
                  <div><p className="text-[9px] text-[#9299a1]">Red</p><p className="mt-1 font-semibold text-[#252a30]">{trust.redemption.cluster}</p></div>
                </div>
              </section>
            </div>
            <div className="mt-5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-[10px] leading-relaxed text-amber-900">
              Firmar autoriza el canje y la quema de puntos. El recibo on-chain demuestra que el canje se registró; no demuestra que el taller ya haya prestado físicamente el servicio.
            </div>
            <Link href={`/firmar-blink/${token}${accessToken ? `?proof=${encodeURIComponent(accessToken)}` : ""}`} className={`mt-5 flex w-full items-center justify-center rounded-lg px-4 py-3 text-xs font-bold text-white ${sessionStatus !== "waiting_customer_signature" ? "pointer-events-none bg-[#9ca3af]" : "bg-[#e60012] hover:bg-[#c90010]"}`}>
              {selectedServiceId === null
                ? "Elige un servicio para continuar"
                : sessionStatus === "waiting_customer_signature"
                  ? "Continuar a firmar"
                  : "Esperando preparación del concesionario…"}
            </Link>
          </>
        ) : (
          <>
            <div className="mt-5 rounded-lg bg-[#f7f8fa] p-3 text-xs text-[#68717b]">La wallet conectada no ha podido verificarse para esta solicitud. Desconéctala para intentar con otra cuenta.</div>
            <button type="button" disabled={disconnecting} onClick={() => { void disconnect().catch(() => setError("No se pudo desconectar la wallet.")); }} className="mt-3 w-full rounded-lg border border-[#e2e5e8] px-4 py-3 text-xs font-semibold text-[#424950] disabled:opacity-50">{disconnecting ? "Desconectando…" : "Desconectar wallet"}</button>
          </>
        )}
        <p className="mt-5 text-center text-[9px] text-[#9299a1]">La firma de verificación no mueve fondos ni autoriza el canje. Nunca compartas tu frase semilla ni claves privadas.</p>
      </section>
    </main>
  );
}
