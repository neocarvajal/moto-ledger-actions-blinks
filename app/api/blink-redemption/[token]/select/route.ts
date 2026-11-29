import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Obsoleto: el servicio queda fijo cuando el concesionario genera el enlace y
 * firma la autorización. Permitir cambiarlo después invalidaría la firma.
 */
export async function POST() {
  return NextResponse.json(
    { error: "El servicio ya está autorizado en el enlace y no puede cambiarse." },
    { status: 410, headers: { "Cache-Control": "no-store" } },
  );
}
