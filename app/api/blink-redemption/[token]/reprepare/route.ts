import { NextResponse } from "next/server";

export const runtime = "nodejs";

/**
 * Obsoleto: con nonce durable la transacción autorizada no caduca por blockhash.
 * El enlace se cancela o se completa; no se reemplaza la transacción firmada.
 */
export async function POST() {
  return NextResponse.json(
    { error: "La transacción autorizada con nonce durable no puede reemplazarse." },
    { status: 410, headers: { "Cache-Control": "no-store" } },
  );
}
