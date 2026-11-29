import { NextResponse } from "next/server";
import {
  getServiceRedemptionSession,
  isServiceRedemptionOwnerTokenValid,
  resetExpiredServiceRedemptionTransaction,
} from "../../../../lib/blink-redemption-store";
import { createAppClient } from "../../../../lib/solana-client";

export const runtime = "nodejs";

export async function POST(request: Request, context: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await context.params;
    if (!(await isServiceRedemptionOwnerTokenValid(token, request.headers.get("x-owner-verification")))) {
      return NextResponse.json({ error: "Solo el concesionario que creó el enlace puede preparar una transacción nueva." }, { status: 403 });
    }
    const session = await getServiceRedemptionSession(token);
    if (!session) return NextResponse.json({ error: "La solicitud expiró o ya no existe." }, { status: 404 });

    const chain = createAppClient(session.cluster);
    const currentBlockHeight = await chain.rpc.getBlockHeight({ commitment: "confirmed" }).send();
    const updated = await resetExpiredServiceRedemptionTransaction(token, currentBlockHeight);
    if (!updated) return NextResponse.json({ error: "La solicitud expiró." }, { status: 404 });
    return NextResponse.json({ status: updated.status }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "No se pudo preparar una transacción nueva." }, { status: 409 });
  }
}
