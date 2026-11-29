import { NextResponse } from "next/server";
import {
  getServiceRedemptionSession,
  updateServiceRedemptionSession,
  isServiceRedemptionOwnerTokenValid,
} from "../../../../lib/service-redemption-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await context.params;
    if (!(await isServiceRedemptionOwnerTokenValid(token, request.headers.get("x-owner-verification")))) {
      return NextResponse.json({ error: "Solo el concesionario que creó el enlace puede cerrar el canje." }, { status: 403 });
    }
    const session = await getServiceRedemptionSession(token);
    if (!session || !["waiting_customer_signature", "signed"].includes(session.status)) {
      return NextResponse.json({ error: "La solicitud no está esperando confirmación." }, { status: 409 });
    }
    const updated = await updateServiceRedemptionSession(token, (current) => ({
      ...current,
      status: "completed",
    }));
    if (!updated) return NextResponse.json({ error: "La solicitud expiró." }, { status: 404 });
    return NextResponse.json({ status: updated.status }, {
      headers: { "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0", Pragma: "no-cache" },
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "No se pudo completar la sesión." }, { status: 409 });
  }
}
