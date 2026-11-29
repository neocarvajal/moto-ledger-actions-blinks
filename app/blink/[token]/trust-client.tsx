"use client";

import { useEffect, useState } from "react";

type TrustData = {
  type: "action";
  title: string;
  description: string;
  disabled?: boolean;
  trust: {
    dealership: { name: string; account: string; owner: string };
    customer: { name: string; idMasked: string; wallet: string };
    redemption: {
      service: string;
      points: string;
      mileageKm: string;
      mint: string;
      cluster: string;
      expiresAt: number;
    };
  };
};

function shortAddress(value: string) {
  return value.length > 18 ? `${value.slice(0, 8)}…${value.slice(-7)}` : value;
}

function explorerAddress(value: string, cluster: string) {
  const selected = cluster === "mainnet" ? "mainnet-beta" : cluster;
  return `https://explorer.solana.com/address/${value}?cluster=${selected}`;
}

export function BlinkTrustClient({ token }: { token: string }) {
  const [data, setData] = useState<TrustData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [origin, setOrigin] = useState("");

  useEffect(() => {
    setOrigin(window.location.origin);
    let active = true;
    void fetch(`/api/actions/service-redemption/${token}`, { cache: "no-store" })
      .then(async (response) => {
        const payload = await response.json() as TrustData & { error?: string };
        if (!response.ok) throw new Error(payload.error ?? "No se pudo verificar el canje.");
        if (active) setData(payload);
      })
      .catch((cause) => {
        if (active) setError(cause instanceof Error ? cause.message : "No se pudo verificar el canje.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [token]);

  if (loading) {
    return <main className="flex min-h-screen items-center justify-center bg-[#f7f8fa] p-5"><p className="text-sm text-[#68717b]">Verificando concesionario y canje directamente en Solana…</p></main>;
  }

  if (!data) {
    return <main className="flex min-h-screen items-center justify-center bg-[#f7f8fa] p-5"><section className="w-full max-w-md rounded-2xl border border-red-100 bg-white p-6 text-sm text-red-700">{error ?? "Solicitud no disponible."}</section></main>;
  }

  const { dealership, customer, redemption } = data.trust;
  const actionUrl = origin ? `${origin}/api/actions/service-redemption/${token}` : "";
  const blinkUrl = actionUrl ? `https://dial.to/?action=solana-action:${encodeURIComponent(actionUrl)}` : "#";

  return (
    <main className="min-h-screen bg-[#f7f8fa] px-4 py-10">
      <section className="mx-auto w-full max-w-xl rounded-2xl border border-[#e9ebee] bg-white p-6 shadow-sm sm:p-8">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#e60012] text-sm font-black text-white">ML</div>
        <p className="mt-5 text-[9px] font-bold tracking-[0.18em] text-[#e60012]">MOTOLEDGER · TRUST LAYER</p>
        <h1 className="mt-2 text-xl font-bold text-[#252a30]">Verifica antes de firmar</h1>
        <p className="mt-2 text-xs leading-relaxed text-[#737b84]">Esta información se contrasta con las cuentas actuales del programa MotoLedger en Solana. No se acepta como prueba únicamente el contenido del enlace.</p>

        <div className="mt-6 space-y-4">
          <section className="rounded-xl border border-[#e9ebee] p-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-[10px] font-bold tracking-wide text-[#68717b]">CONCESIONARIO VERIFICADO</h2>
              <span className="rounded-full bg-[#eaf8ef] px-2.5 py-1 text-[9px] font-bold text-[#168354]">On-chain</span>
            </div>
            <p className="mt-2 text-sm font-bold text-[#252a30]">{dealership.name}</p>
            <p className="mt-2 break-all font-mono text-[10px] text-[#68717b]">{dealership.account}</p>
            <a className="mt-2 inline-block text-[10px] font-semibold text-[#d90011] underline" href={explorerAddress(dealership.account, redemption.cluster)} target="_blank" rel="noreferrer">Ver cuenta en Explorer ↗</a>
          </section>

          <section className="rounded-xl border border-[#e9ebee] p-4">
            <h2 className="text-[10px] font-bold tracking-wide text-[#68717b]">CLIENTE Y WALLET VINCULADA</h2>
            <p className="mt-2 text-sm font-bold text-[#252a30]">{customer.name}</p>
            <p className="mt-1 text-[10px] text-[#68717b]">Identificación: {customer.idMasked}</p>
            <p className="mt-3 text-[9px] font-semibold uppercase text-[#9299a1]">Wallet que debe firmar</p>
            <p className="mt-1 break-all font-mono text-[10px] text-[#424950]">{customer.wallet}</p>
          </section>

          <section className="rounded-xl border border-[#e9ebee] bg-[#fafbfc] p-4">
            <h2 className="text-[10px] font-bold tracking-wide text-[#68717b]">DETALLE DEL CANJE</h2>
            <p className="mt-2 text-sm font-bold text-[#252a30]">{redemption.service}</p>
            <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
              <div><p className="text-[9px] text-[#9299a1]">Puntos a quemar</p><p className="mt-1 font-bold text-[#e60012]">{BigInt(redemption.points).toLocaleString("es-VE")}</p></div>
              <div><p className="text-[9px] text-[#9299a1]">Kilometraje</p><p className="mt-1 font-semibold text-[#252a30]">{BigInt(redemption.mileageKm).toLocaleString("es-VE")} km</p></div>
            </div>
            <p className="mt-3 break-all font-mono text-[9px] text-[#68717b]">Mint Token-2022: {redemption.mint}</p>
          </section>
        </div>

        <div className="mt-5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-[10px] leading-relaxed text-amber-900">
          Firmar autoriza el canje y la quema de puntos. El recibo on-chain demuestra que el canje se registró; no demuestra que el taller ya haya prestado físicamente el servicio.
        </div>

        <a href={blinkUrl} target="_blank" rel="noreferrer" className={`mt-5 flex w-full items-center justify-center rounded-lg px-4 py-3 text-xs font-bold text-white ${data.disabled ? "pointer-events-none bg-[#9ca3af]" : "bg-[#e60012] hover:bg-[#c90010]"}`}>
          {data.disabled ? "Esperando autorización del concesionario" : "Continuar en wallet para firmar"}
        </a>
        <p className="mt-3 text-center text-[9px] text-[#9299a1]">Nunca compartas tu frase semilla ni claves privadas.</p>
      </section>
    </main>
  );
}
