import { NextResponse } from "next/server";
import { address } from "@solana/kit";
import {
  getServiceRedemptionSession,
  isServiceRedemptionAccessTokenValid,
  selectBlinkService,
} from "../../../../lib/blink-redemption-store";
import { createAppClient } from "../../../../lib/solana-client";
import { deriveToken2022Ata } from "../../../../lib/moto-ledger/pdas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await context.params;
    const body = await request.json() as { walletAddress?: unknown; serviceId?: unknown };
    const session = await getServiceRedemptionSession(token);
    if (!session) return NextResponse.json({ error: "La solicitud expiró o ya no existe." }, { status: 404 });

    const proof = request.headers.get("x-wallet-verification");
    if (!(await isServiceRedemptionAccessTokenValid(token, session.walletAddress, proof))) {
      return NextResponse.json({ error: "Verifica primero la propiedad de tu wallet." }, { status: 403 });
    }
    if (body.walletAddress !== session.walletAddress || typeof body.serviceId !== "number") {
      return NextResponse.json({ error: "La selección o la wallet no son válidas." }, { status: 400 });
    }

    const chain = createAppClient(session.cluster);
    const [tokenAccount] = await deriveToken2022Ata(address(session.walletAddress), address(session.mint));
    const accountInfo = await chain.rpc.getAccountInfo(tokenAccount, { encoding: "base64" }).send();
    let pointsBalance = 0n;
    if (accountInfo.value) {
      const balance = await chain.rpc.getTokenAccountBalance(tokenAccount).send();
      pointsBalance = BigInt(balance.value.amount);
    }
    const service = session.catalogServices.find((item) => item.id === body.serviceId);
    if (!service) return NextResponse.json({ error: "El servicio no pertenece al catálogo de este enlace." }, { status: 404 });
    if (pointsBalance < BigInt(service.puntos)) {
      return NextResponse.json({ error: "No tienes puntos suficientes para este servicio." }, { status: 409 });
    }

    const updated = await selectBlinkService(token, body.serviceId);
    if (!updated) return NextResponse.json({ error: "La solicitud expiró." }, { status: 404 });
    return NextResponse.json({
      status: updated.status,
      serviceId: updated.servicioId,
      servicioNombre: updated.servicioNombre,
      puntos: updated.puntos,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "No se pudo seleccionar el servicio." }, { status: 409 });
  }
}
