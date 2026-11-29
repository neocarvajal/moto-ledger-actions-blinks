import { NextResponse } from "next/server";
import { address } from "@solana/kit";
import {
  getServiceRedemptionSession,
  updateServiceRedemptionSession,
  claimServiceRedemptionValue,
  isServiceRedemptionAccessTokenValid,
} from "../../../../lib/service-redemption-store";
import { createAppClient } from "../../../../lib/solana-client";
import { deriveCatalogoServiciosPda, deriveToken2022Ata } from "../../../../lib/moto-ledger/pdas";
import { validateRedemptionIntentOnChain } from "../../../../lib/service-redemption-chain-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await context.params;
    const body = await request.json() as { walletAddress?: unknown; serviceId?: unknown };
    const session = await getServiceRedemptionSession(token);
    if (!session || session.status !== "waiting_customer_ready") {
      return NextResponse.json({ error: "Esta solicitud ya no permite seleccionar servicios." }, { status: 409 });
    }
    const proof = request.headers.get("x-wallet-verification");
    if (!(await isServiceRedemptionAccessTokenValid(token, session.walletAddress, proof))) {
      return NextResponse.json({ error: "Verifica primero la propiedad de tu wallet." }, { status: 403 });
    }
    if (body.walletAddress !== session.walletAddress || !Number.isInteger(body.serviceId)) {
      return NextResponse.json({ error: "La selección o la wallet no son válidas." }, { status: 400 });
    }

    const selected = session.catalogServices.find((item) => item.id === body.serviceId);
    if (!selected) return NextResponse.json({ error: "El servicio no pertenece al catálogo de esta solicitud." }, { status: 404 });

    const chain = createAppClient(session.cluster);
    const [catalogPda] = await deriveCatalogoServiciosPda(address(session.concesionario));
    const catalog = await chain.registro.accounts.catalogoServicios.fetch(catalogPda);
    const current = catalog.data.servicios.find((item) => item.id === selected.id);
    if (!current || !current.activo || current.puntos.toString() !== selected.puntos) {
      return NextResponse.json({ error: "El servicio cambió o dejó de estar disponible en el catálogo. Actualiza el enlace con el concesionario." }, { status: 409 });
    }

    const candidate = {
      ...session,
      servicioId: selected.id,
      servicioNombre: selected.nombre,
      puntos: selected.puntos,
      status: "ready_to_prepare" as const,
    };
    const validated = await validateRedemptionIntentOnChain(chain, candidate);
    const [tokenAccount] = await deriveToken2022Ata(address(validated.wallet), address(validated.mint));
    const tokenAccountInfo = await chain.rpc.getAccountInfo(tokenAccount, { encoding: "base64" }).send();
    let pointsBalance = 0n;
    if (tokenAccountInfo.value) {
      const tokenBalance = await chain.rpc.getTokenAccountBalance(tokenAccount).send();
      pointsBalance = BigInt(tokenBalance.value.amount);
    }
    if (pointsBalance < BigInt(selected.puntos)) {
      return NextResponse.json({ error: "No tienes puntos suficientes para este servicio." }, { status: 409 });
    }
    const claimed = await claimServiceRedemptionValue(token, "selection", String(selected.id));
    if (!claimed) return NextResponse.json({ error: "Ya se seleccionó un servicio para este enlace." }, { status: 409 });
    const updated = await updateServiceRedemptionSession(token, (currentSession) => {
      if (currentSession.status !== "waiting_customer_ready") throw new Error("La solicitud ya fue utilizada.");
      return {
        ...currentSession,
        servicioId: selected.id,
        servicioNombre: selected.nombre,
        puntos: selected.puntos,
        status: "ready_to_prepare",
      };
    });
    if (!updated) return NextResponse.json({ error: "La solicitud expiró." }, { status: 404 });

    return NextResponse.json({ status: updated.status, serviceId: updated.servicioId }, {
      headers: { "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0", Pragma: "no-cache" },
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "No se pudo seleccionar el servicio." }, { status: 409 });
  }
}
