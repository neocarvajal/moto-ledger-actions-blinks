import { NextResponse } from "next/server";

export const runtime = "nodejs";

/**
 * Obsoleto: el concesionario publica todas las transacciones preautorizadas a
 * la vez en `/authorizations` y el cliente elige una en `/select`.
 */
export async function POST() {
  return NextResponse.json(
    { error: "Las transacciones se publican en el endpoint de autorizaciones." },
    { status: 410, headers: { "Cache-Control": "no-store" } },
  );
}
