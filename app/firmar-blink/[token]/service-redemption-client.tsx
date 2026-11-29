"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { address, getBase64Encoder, getTransactionDecoder, getBase64EncodedWireTransaction, type Base64EncodedWireTransaction } from "@solana/kit";
import { useConnectedWallet, useConnect, useDisconnect, useWallets } from "@solana/kit-plugin-wallet/react";
import { useAppClient } from "../../lib/client-provider";
import { useCluster } from "../../components/cluster-context";
import { validateRedemptionIntentOnChain } from "../../lib/blink-redemption-chain-validation";
import { deriveCanjeServicioPda } from "../../lib/moto-ledger/pdas";

type Session = {
  owner: string;
  concesionario: string;
  cliente: string;
  venta: string;
  moto: string;
  clienteNombre: string;
  clienteCedula: string;
  walletAddress: string;
  mint: string;
  servicioId: number;
  servicioNombre: string;
  puntos: string;
  kilometrajeActual: string;
  idCanje: string;
  nonceAddress?: string;
  cluster: "devnet" | "testnet" | "mainnet" | "localnet";
  transaction: string | null;
  signedTransaction: string | null;
  status: "waiting_customer_ready" | "ready_to_prepare" | "waiting_customer_selection" | "waiting_customer_signature" | "signed" | "completed" | "cancelled";
  expiresAt: number;
  walletRequired?: boolean;
};

function shortAddress(value: string) {
  return value.length > 16 ? `${value.slice(0, 7)}…${value.slice(-7)}` : value;
}

export function BlinkRedemptionClient({ token }: { token: string }) {
  const searchParams = useSearchParams();
  const urlProof = searchParams.get("proof");
  const client = useAppClient();
  const { cluster, setCluster, clearCluster } = useCluster();
  const wallets = useWallets(client);
  const connected = useConnectedWallet(client);
  const { dispatchAsync: connect, isRunning: connecting } = useConnect(client);
  const { dispatchAsync: disconnect, isRunning: disconnecting } = useDisconnect(client);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const [signing, setSigning] = useState(false);
  const [verifiedReceiptKey, setVerifiedReceiptKey] = useState<string | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [verifiedWalletAddress, setVerifiedWalletAddress] = useState<string | null>(null);
  const [verifyingWallet, setVerifyingWallet] = useState(false);
  const [broadcastSignature, setBroadcastSignature] = useState<string | null>(null);
  const verificationRef = useRef<string | null>(null);
  const lastTransactionRef = useRef<string | null | undefined>(undefined);
  const sessionStatus = session?.status;
  const sessionExpiresAt = session?.expiresAt;
  const connectedWalletAddress = connected?.account.address;
  const walletVerificationStale = Boolean(accessToken && connectedWalletAddress !== verifiedWalletAddress);
  const activeAccessToken = walletVerificationStale ? null : accessToken;

  const loadSession = useCallback(async () => {
    const response = await fetch(`/api/blink-redemption/${token}`, {
      cache: "no-store",
      headers: activeAccessToken ? { "x-wallet-verification": activeAccessToken } : {},
    });
    const payload = (await response.json()) as Session & { error?: string };
    if (!response.ok) throw new Error(payload.error ?? "La solicitud expiró.");
    return payload;
  }, [token, activeAccessToken]);

  useEffect(() => {
    let active = true;
    void loadSession().then((data) => {
      if (!active) return;
      setSession(data);
      if (data.cluster !== cluster) setCluster(data.cluster);
    }).catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : "No se pudo cargar el canje.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; clearCluster(); };
  }, [loadSession, cluster, setCluster, clearCluster]);

  useEffect(() => {
    const transaction = session?.transaction ?? null;
    if (lastTransactionRef.current === undefined) {
      lastTransactionRef.current = transaction;
      return;
    }
    if (lastTransactionRef.current === transaction) return;
    lastTransactionRef.current = transaction;
    // The dealer replaced the expired transaction in the same link.
    setBroadcastSignature(null);
    setError(null);
  }, [session?.transaction]);

  useEffect(() => {
    if (!sessionStatus || ["completed", "cancelled"].includes(sessionStatus)) return;
    const checkExpiry = () => {
      if (sessionExpiresAt) setExpired(Date.now() >= sessionExpiresAt);
    };
    checkExpiry();
    const timer = window.setInterval(checkExpiry, 1000);
    const poll = window.setInterval(() => {
      void loadSession().then(setSession).catch((cause) => setError(cause instanceof Error ? cause.message : "No se pudo actualizar la solicitud."));
    }, 2000);
    return () => { window.clearInterval(timer); window.clearInterval(poll); };
  }, [sessionStatus, sessionExpiresAt, loadSession]);

  useEffect(() => {
    if (
      !session?.walletRequired ||
      !connectedWalletAddress ||
      verificationRef.current === connectedWalletAddress
    ) return;

    let active = true;
    setAccessToken(null);
    setVerifyingWallet(true);
    setError(null);

    void (async () => {
      try {
        let resolvedAccessToken = urlProof;
        if (resolvedAccessToken) {
          // Try the proof passed from the trust page to skip an extra sign-message step.
          const privateResponse = await fetch(`/api/blink-redemption/${token}`, {
            cache: "no-store",
            headers: { "x-wallet-verification": resolvedAccessToken },
          });
          const privateSession = await privateResponse.json() as Session & { error?: string };
          if (privateResponse.ok && !privateSession.walletRequired) {
            if (active) {
              verificationRef.current = connectedWalletAddress;
              setAccessToken(resolvedAccessToken);
              setVerifiedWalletAddress(connectedWalletAddress);
              setSession(privateSession);
              setExpired(Date.now() >= privateSession.expiresAt);
            }
            return;
          }
          resolvedAccessToken = null;
        }

        const challengeResponse = await fetch(
          `/api/actions/blink-redemption/${token}/verify/challenge`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            cache: "no-store",
            body: JSON.stringify({ account: connectedWalletAddress }),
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
        let binary = "";
        for (const byte of signature) binary += String.fromCharCode(byte);

        const verifyResponse = await fetch(
          `/api/actions/blink-redemption/${token}/verify`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            cache: "no-store",
            body: JSON.stringify({ account: connectedWalletAddress, signature: btoa(binary) }),
          },
        );
        const verified = await verifyResponse.json() as { accessToken?: string; error?: string };
        if (!verifyResponse.ok || !verified.accessToken) {
          throw new Error(verified.error ?? "No se pudo verificar la propiedad de la wallet.");
        }

        const privateResponse = await fetch(`/api/blink-redemption/${token}`, {
          cache: "no-store",
          headers: { "x-wallet-verification": verified.accessToken },
        });
        const privateSession = await privateResponse.json() as Session & { error?: string };
        if (!privateResponse.ok || privateSession.walletRequired) {
          throw new Error(privateSession.error ?? "No se pudieron cargar los detalles protegidos del canje.");
        }
        if (active) {
          verificationRef.current = connectedWalletAddress;
          setAccessToken(verified.accessToken);
          setVerifiedWalletAddress(connectedWalletAddress);
          setSession(privateSession);
        }
      } catch (cause) {
        if (active) {
          setError(cause instanceof Error ? cause.message : "No se pudo verificar la wallet.");
          verificationRef.current = null;
        }
      } finally {
        if (active) setVerifyingWallet(false);
      }
    })();

    return () => {
      active = false;
      if (verificationRef.current !== connectedWalletAddress) verificationRef.current = null;
    };
  }, [session?.walletRequired, connectedWalletAddress, token, client, urlProof]);

  useEffect(() => {
    if (!walletVerificationStale) return;
    verificationRef.current = null;
    let active = true;
    void fetch(`/api/blink-redemption/${token}`, { cache: "no-store" })
      .then(async (response) => {
        const publicSession = await response.json() as Session;
        if (response.ok && active) setSession(publicSession);
      })
      .catch(() => {
        if (active) setSession(null);
      });
    return () => { active = false; };
  }, [connectedWalletAddress, walletVerificationStale, token]);

  const signedSession = session && ["waiting_customer_signature", "signed", "completed"].includes(session.status) ? session : null;
  const signedCliente = signedSession?.cliente;
  const signedIdCanje = signedSession?.idCanje;
  const signedWalletAddress = signedSession?.walletAddress;
  const signedConcesionario = signedSession?.concesionario;
  const signedMint = signedSession?.mint;
  const signedServicioId = signedSession?.servicioId;
  const signedPuntos = signedSession?.puntos;
  const signedVenta = signedSession?.venta;
  const signedMoto = signedSession?.moto;
  const signedReceiptKey = signedSession
    ? [signedSession.cliente, signedSession.idCanje, signedSession.walletAddress, signedSession.concesionario, signedSession.mint, signedSession.servicioId, signedSession.puntos, signedSession.venta, signedSession.moto].join(":")
    : null;
  const completionVerified = signedReceiptKey !== null && verifiedReceiptKey === signedReceiptKey;

  useEffect(() => {
    let active = true;
    if (!signedCliente || !signedIdCanje || !signedWalletAddress || !signedConcesionario || !signedMint || signedServicioId === undefined || !signedPuntos || !signedVenta || !signedMoto) return;
    const verifyReceipt = async () => {
      try {
        const [receiptPda] = await deriveCanjeServicioPda(address(signedCliente), BigInt(signedIdCanje));
        const receipt = await client.registro.accounts.canjeServicio.fetch(receiptPda).catch(() => null);
        if (!receipt || !active) return;
        const data = receipt.data;
        if (
          data.cliente === signedCliente &&
          data.wallet === signedWalletAddress &&
          data.concesionario === signedConcesionario &&
          data.mint === signedMint &&
          data.idCanje === BigInt(signedIdCanje) &&
          data.servicioId === signedServicioId &&
          data.puntos === BigInt(signedPuntos) &&
          data.venta === signedVenta &&
          data.moto === signedMoto
        ) setVerifiedReceiptKey(signedReceiptKey);
      } catch {
        // The receipt does not exist until the wallet broadcasts the signed transaction.
      }
    };
    void verifyReceipt();
    const poll = window.setInterval(() => { void verifyReceipt(); }, 2000);
    return () => { active = false; window.clearInterval(poll); };
  }, [client, signedCliente, signedIdCanje, signedWalletAddress, signedConcesionario, signedMint, signedServicioId, signedPuntos, signedVenta, signedMoto, signedReceiptKey]);

  const sign = async () => {
    if (!session?.transaction || !connected?.signer || connected.account.address !== session.walletAddress || signing) return;
    setSigning(true);
    setError(null);
    try {
      await validateRedemptionIntentOnChain(client, session);
      const tx = getTransactionDecoder().decode(getBase64Encoder().encode(session.transaction));
      const signer = connected.signer;
      if (!("modifyAndSignTransactions" in signer)) {
        throw new Error("Esta wallet no permite firmar transacciones preparadas. Usa una wallet compatible con Solana Wallet Standard.");
      }
      // Once the wallet returns a signed transaction it belongs to the customer:
      // send it and report the real Solana error instead of discarding the signature.
      const [signed] = await signer.modifyAndSignTransactions([tx]);
      const sameBytes = signed.messageBytes.length === tx.messageBytes.length &&
        Array.from(signed.messageBytes).every((byte, index) => byte === tx.messageBytes[index]);
      if (!sameBytes) {
        throw new Error("La wallet modificó la transacción autorizada por el concesionario. Firma cancelada.");
      }
      const customerSignature = signed.signatures[address(session.walletAddress)];
      if (!customerSignature || customerSignature.every((byte) => byte === 0)) {
        throw new Error("La wallet no devolvió la firma del cliente.");
      }
      const wireTransaction = getBase64EncodedWireTransaction(signed) as Base64EncodedWireTransaction;
      const signature = await client.rpc.sendTransaction(wireTransaction, {
        encoding: "base64",
        preflightCommitment: "confirmed",
        maxRetries: 3n,
      }).send();
      setBroadcastSignature(signature);
      for (let attempt = 0; attempt < 30; attempt += 1) {
        const statuses = await client.rpc.getSignatureStatuses([signature]).send();
        const status = statuses.value[0];
        if (status?.err) throw new Error(`La transacción fue rechazada por Solana: ${JSON.stringify(status.err)}`);
        if (status?.confirmationStatus === "confirmed" || status?.confirmationStatus === "finalized") break;
        await new Promise((resolve) => window.setTimeout(resolve, 1000));
      }
      setSession(await loadSession());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo firmar el canje.");
    } finally {
      setSigning(false);
    }
  };

  if (loading) return <main className="flex min-h-screen items-center justify-center bg-[#f7f8fa] p-5"><p className="text-sm text-[#68717b]">Consultando solicitud en Solana…</p></main>;
  if (!session) return <main className="flex min-h-screen items-center justify-center bg-[#f7f8fa] p-5"><section className="max-w-md rounded-2xl bg-white p-6 text-sm text-red-700">{error ?? "Solicitud no disponible."}</section></main>;

  if (session.walletRequired || walletVerificationStale) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#f7f8fa] p-5">
        <section className="w-full max-w-md rounded-2xl border border-[#e9ebee] bg-white p-6 shadow-sm sm:p-8">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#e60012] text-sm font-black text-white">ML</div>
          <p className="mt-5 text-[9px] font-bold tracking-[0.18em] text-[#e60012]">MOTOLEDGER · CANJE TOKEN-2022</p>
          <h1 className="mt-2 text-xl font-bold text-[#252a30]">Verifica tu wallet</h1>
          <p className="mt-2 text-xs leading-relaxed text-[#737b84]">Los datos del cliente y del canje permanecen protegidos. Conecta la wallet vinculada al cliente y firma un mensaje de verificación. Esta firma no mueve fondos ni autoriza el canje.</p>
          <div className="mt-5 rounded-xl border border-[#e9ebee] bg-[#fafbfc] p-4 text-xs text-[#68717b]">
            <p className="font-semibold text-[#424950]">Solicitud temporal de MotoLedger</p>
            <p className="mt-2">Red: {session.cluster}</p>
            <p className="mt-1">Los detalles se mostrarán después de verificar la propiedad de la wallet.</p>
          </div>
          {error && <p role="alert" className="mt-4 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">{error}</p>}
          {verifyingWallet ? (
            <p className="mt-5 rounded-lg bg-[#f7f8fa] p-3 text-xs text-[#68717b]">Verificando la wallet mediante una firma de mensaje…</p>
          ) : !connected ? (
            <div className="mt-5 space-y-2">
              <p className="text-xs font-semibold text-[#424950]">Selecciona tu wallet</p>
              {wallets.map((wallet) => (
                <button key={wallet.name} type="button" disabled={connecting} onClick={() => { void connect(wallet).catch((cause) => setError(cause instanceof Error ? cause.message : "No se pudo conectar la wallet.")); }} className="flex w-full items-center gap-3 rounded-xl border border-[#e2e5e8] px-4 py-3 text-left text-xs font-semibold text-[#424950] hover:border-[#e60012] disabled:opacity-50">
                  {wallet.icon && <Image src={wallet.icon} alt="" width={24} height={24} unoptimized className="h-6 w-6 rounded-md" />}
                  {wallet.name}
                </button>
              ))}
            </div>
          ) : (
            <>
              <div className="mt-5 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">La wallet conectada no coincide o no pudo verificarse. Desconéctala e intenta con la cuenta registrada en el concesionario.</div>
              <button type="button" disabled={disconnecting} onClick={() => { void disconnect().catch(() => setError("No se pudo desconectar la wallet.")); }} className="mt-3 w-full rounded-lg border border-[#e2e5e8] px-4 py-3 text-xs font-semibold text-[#424950] disabled:opacity-50">{disconnecting ? "Desconectando…" : "Desconectar wallet"}</button>
            </>
          )}
        </section>
      </main>
    );
  }

  const canSign = session.status === "waiting_customer_signature" && !expired && !broadcastSignature && !completionVerified && Boolean(session.transaction) && connected?.account.address === session.walletAddress;

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f7f8fa] p-5">
      <section className="w-full max-w-md rounded-2xl border border-[#e9ebee] bg-white p-6 shadow-sm sm:p-8">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#e60012] text-sm font-black text-white">ML</div>
        <p className="mt-5 text-[9px] font-bold tracking-[0.18em] text-[#e60012]">MOTOLEDGER · CANJE TOKEN-2022</p>
        <h1 className="mt-2 text-xl font-bold text-[#252a30]">Autorizar canje de puntos</h1>
        <p className="mt-2 text-xs leading-relaxed text-[#737b84]">Revisa los datos antes de firmar. Tu wallet autorizará la quema de puntos indicada; no compartas tu frase semilla ni claves privadas.</p>
        <p className="mt-2 text-[10px] leading-relaxed text-[#858d96]">El concesionario ya autorizó esta transacción con un nonce durable: puedes abrir el enlace y firmar cuando quieras, sin depender de un blockhash reciente.</p>
        <div className="mt-5 rounded-xl bg-[#f7f8fa] p-4 text-xs">
          <div className="grid grid-cols-2 gap-4">
            <div className="col-span-2"><p className="text-[9px] font-semibold uppercase text-[#9299a1]">Servicio</p><p className="mt-1 font-bold text-[#252a30]">{session.servicioNombre}</p></div>
            <div><p className="text-[9px] font-semibold uppercase text-[#9299a1]">Puntos a quemar</p><p className="mt-1 text-lg font-bold text-[#e60012]">{BigInt(session.puntos).toLocaleString("es-VE")}</p></div>
            <div><p className="text-[9px] font-semibold uppercase text-[#9299a1]">Kilometraje</p><p className="mt-1 font-semibold text-[#252a30]">{BigInt(session.kilometrajeActual).toLocaleString("es-VE")} km</p></div>
            <div className="col-span-2"><p className="text-[9px] font-semibold uppercase text-[#9299a1]">Cliente</p><p className="mt-1 font-semibold text-[#252a30]">{session.clienteNombre} · C.I. {session.clienteCedula}</p></div>
            <div className="col-span-2"><p className="text-[9px] font-semibold uppercase text-[#9299a1]">Concesionario</p><p className="mt-1 break-all font-mono text-[#424950]">{shortAddress(session.concesionario)}</p></div>
            <div className="col-span-2"><p className="text-[9px] font-semibold uppercase text-[#9299a1]">Mint de puntos Token-2022</p><p className="mt-1 break-all font-mono text-[#424950]">{shortAddress(session.mint)}</p></div>
            <div className="col-span-2"><p className="text-[9px] font-semibold uppercase text-[#9299a1]">Wallet que debe firmar</p><p className="mt-1 break-all font-mono text-[#424950]">{session.walletAddress}</p></div>
          </div>
        </div>
        {error && <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-xs text-red-700">{error}</p>}
        {(expired && !completionVerified && !broadcastSignature) || session.status === "cancelled" ? (
          <p className="mt-5 rounded-lg bg-amber-50 p-3 text-xs text-amber-800">La solicitud expiró o fue cancelada. Pide al concesionario que te envíe un enlace nuevo.</p>
        ) : completionVerified ? (
          <div className="mt-5 rounded-xl border border-[#ccebd9] bg-[#f3fbf6] p-6 text-center">
            <div className="relative mx-auto flex h-20 w-20 items-center justify-center">
              <span className="absolute inset-0 animate-ping rounded-full bg-[#d8f4e4] opacity-60" />
              <span className="relative flex h-16 w-16 animate-bounce items-center justify-center rounded-full bg-[#e7f8ee] text-3xl font-bold text-[#168354]">✓</span>
            </div>
            <h2 className="mt-5 text-lg font-bold text-[#252a30]">¡Canje completado!</h2>
            <p className="mt-2 text-xs leading-relaxed text-[#527363]">La transacción fue confirmada y el recibo verificado directamente en Solana. Los puntos ya fueron quemados de tu saldo.</p>
            <div className="mt-5 rounded-lg border border-[#dcefe3] bg-white p-4 text-left">
              <p className="text-[9px] font-bold tracking-wider text-[#168354]">SERVICIO CANJEADO</p>
              <p className="mt-1 text-sm font-bold text-[#252a30]">{session.servicioNombre}</p>
              <div className="mt-3 flex items-center justify-between gap-3 text-xs">
                <span className="text-[#68717b]">Puntos utilizados</span>
                <strong className="text-[#168354]">{BigInt(session.puntos).toLocaleString("es-VE")} puntos</strong>
              </div>
            </div>
            <p className="mt-4 text-[10px] text-[#68717b]">Ya puedes cerrar esta página con seguridad.</p>
          </div>
        ) : broadcastSignature ? (
          <p className="mt-5 rounded-lg bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">Firma enviada a Solana. Verificando el recibo del canje…</p>
        ) : session.status === "signed" ? (
          <p className="mt-5 rounded-lg bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">Firma recibida. Verificando el recibo del canje directamente en Solana…</p>
        ) : cluster !== session.cluster ? (
          <p className="mt-5 text-xs text-[#68717b]">Conectando a {session.cluster}…</p>
        ) : !connected ? (
          <div className="mt-5 space-y-2">
            <p className="text-xs font-semibold text-[#424950]">Selecciona tu wallet para autorizar el canje</p>
            {wallets.map((wallet) => <button key={wallet.name} type="button" disabled={connecting} onClick={() => { void connect(wallet).catch((cause) => { setError(cause instanceof Error ? cause.message : "No se pudo conectar la wallet."); }); }} className="flex w-full items-center gap-3 rounded-xl border border-[#e2e5e8] px-4 py-3 text-left text-xs font-semibold text-[#424950] hover:border-[#e60012] disabled:opacity-50">{wallet.icon && <Image src={wallet.icon} alt="" width={24} height={24} unoptimized className="h-6 w-6 rounded-md" />}{wallet.name}</button>)}
          </div>
        ) : connected.account.address !== session.walletAddress ? (
          <p className="mt-5 rounded-lg bg-amber-50 p-3 text-xs text-amber-800">Conecta la wallet vinculada a este cliente: {shortAddress(session.walletAddress)}.</p>
        ) : !canSign ? (
          <p className="mt-5 rounded-lg bg-[#f7f8fa] p-3 text-xs text-[#68717b]">{session.status === "waiting_customer_selection" ? "Elige el servicio en la página anterior y vuelve aquí para firmar." : session.status === "ready_to_prepare" || session.status === "waiting_customer_ready" ? "Servicio elegido. Espera mientras el concesionario prepara la transacción en Solana…" : "Wallet conectada. El concesionario todavía está autorizando el canje en Solana; actualiza esta página en unos instantes."}</p>
        ) : (
          <button type="button" disabled={signing} onClick={() => void sign()} className="mt-5 w-full rounded-xl bg-[#e60012] px-4 py-3 text-xs font-bold text-white hover:bg-[#c90010] disabled:opacity-50">{signing ? "Esperando firma…" : `Autorizar quema de ${BigInt(session.puntos).toLocaleString("es-VE")} puntos`}</button>
        )}
        <p className="mt-5 text-center text-[10px] leading-relaxed text-[#9299a1]">El saldo y el resultado definitivo se verifican en la blockchain. Esta página solo transporta la solicitud temporal de firma.</p>
      </section>
    </main>
  );
}
