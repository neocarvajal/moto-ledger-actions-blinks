import { NextResponse } from "next/server";
import { address } from "@solana/kit";
import {
  getServiceRedemptionSession,
  isServiceRedemptionOwnerTokenValid,
  storeBlinkPreauthorizations,
  type BlinkAuthorization,
} from "../../../../lib/blink-redemption-store";
import { decodeDurableNonceTransaction } from "../../../../lib/blink-redemption-transaction";

export const runtime = "nodejs";

function hasSignature(value: Uint8Array | null | undefined) {
  return Boolean(value && value.some((byte) => byte !== 0));
}

export async function POST(request: Request, context: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await context.params;
    if (!(await isServiceRedemptionOwnerTokenValid(token, request.headers.get("x-owner-verification")))) {
      return NextResponse.json({ error: "Solo el concesionario que creó el enlace puede autorizar servicios." }, { status: 403 });
    }
    const body = (await request.json()) as { authorizations?: unknown };
    if (!Array.isArray(body.authorizations) || body.authorizations.length === 0 || body.authorizations.length > 255) {
      return NextResponse.json({ error: "La lista de autorizaciones no es válida." }, { status: 400 });
    }

    const session = await getServiceRedemptionSession(token);
    if (!session || !["waiting_customer_ready", "ready_to_prepare"].includes(session.status)) {
      return NextResponse.json({ error: "La solicitud expiró o ya no acepta autorizaciones." }, { status: 409 });
    }

    const authorizations: BlinkAuthorization[] = [];
    for (const raw of body.authorizations) {
      const item = raw as Partial<BlinkAuthorization>;
      if (typeof item.serviceId !== "number" || typeof item.transaction !== "string" ||
          typeof item.nonceAddress !== "string" || item.transaction.length > 20_000) {
        throw new Error("Una de las autorizaciones no es válida.");
      }
      const { transaction, nonceAccountAddress } = await decodeDurableNonceTransaction(item.transaction);
      if (nonceAccountAddress !== item.nonceAddress) {
        throw new Error("La transacción no usa el nonce durable autorizado para ese servicio.");
      }
      if (!hasSignature(transaction.signatures[address(session.owner)])) {
        throw new Error("Una de las transacciones no tiene la firma del concesionario.");
      }
      authorizations.push({ serviceId: item.serviceId, transaction: item.transaction, nonceAddress: item.nonceAddress });
    }

    const updated = await storeBlinkPreauthorizations(token, authorizations);
    if (!updated) return NextResponse.json({ error: "La solicitud expiró." }, { status: 404 });
    return NextResponse.json({
      status: updated.status,
      services: Object.keys(updated.preauthorizedTransactions).map(Number),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "No se pudieron guardar las autorizaciones." }, { status: 409 });
  }
}
