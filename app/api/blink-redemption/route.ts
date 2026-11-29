import { NextResponse } from "next/server";
import {
  createServiceRedemptionSession,
  createServiceRedemptionOwnerToken,
  hashServiceRedemptionOwnerToken,
  isRedemptionAddress,
  type RedemptionCluster,
} from "../../lib/blink-redemption-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CLUSTERS: RedemptionCluster[] = ["devnet"];

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    if (
      typeof body.token !== "string" || !/^[a-f0-9]{64}$/.test(body.token) ||
      !isRedemptionAddress(body.owner) ||
      !isRedemptionAddress(body.concesionario) ||
      !isRedemptionAddress(body.cliente) ||
      !isRedemptionAddress(body.venta) ||
      !isRedemptionAddress(body.moto) ||
      !isRedemptionAddress(body.walletAddress) ||
      !isRedemptionAddress(body.mint) ||
      (body.nonceAddress !== undefined && body.nonceAddress !== "" && !isRedemptionAddress(body.nonceAddress)) ||
      typeof body.clienteNombre !== "string" || !body.clienteNombre.trim() || body.clienteNombre.length > 120 ||
      typeof body.clienteCedula !== "string" || !body.clienteCedula.trim() || body.clienteCedula.length > 32 ||
      typeof body.servicioNombre !== "string" || !body.servicioNombre.trim() || body.servicioNombre.length > 100 ||
      typeof body.puntos !== "string" || !/^\d+$/.test(body.puntos) ||
      !Array.isArray(body.catalogServices) || body.catalogServices.length === 0 || body.catalogServices.length > 255 ||
      body.catalogServices.some((item) => !item || typeof item !== "object" ||
        typeof (item as Record<string, unknown>).id !== "number" ||
        typeof (item as Record<string, unknown>).nombre !== "string" ||
        typeof (item as Record<string, unknown>).descripcion !== "string" ||
        typeof (item as Record<string, unknown>).puntos !== "string" ||
        !/^\d+$/.test((item as Record<string, unknown>).puntos as string)) ||
      typeof body.kilometrajeActual !== "string" || !/^\d+$/.test(body.kilometrajeActual) ||
      typeof body.idCanje !== "string" || !/^\d+$/.test(body.idCanje) ||
      typeof body.servicioId !== "number" || !Number.isInteger(body.servicioId) ||
      typeof body.cluster !== "string" || !CLUSTERS.includes(body.cluster as RedemptionCluster)
    ) {
      return NextResponse.json({ error: "Los datos de la solicitud de canje no son válidos." }, { status: 400 });
    }

    const token = body.token;
    const ownerToken = createServiceRedemptionOwnerToken();
    const session = await createServiceRedemptionSession(token, {
      owner: body.owner,
      ownerAccessTokenHash: hashServiceRedemptionOwnerToken(ownerToken),
      concesionario: body.concesionario,
      cliente: body.cliente,
      venta: body.venta,
      moto: body.moto,
      clienteNombre: body.clienteNombre.trim(),
      clienteCedula: body.clienteCedula.trim(),
      walletAddress: body.walletAddress,
      mint: body.mint,
      nonceAddress: typeof body.nonceAddress === "string" ? body.nonceAddress : "",
      catalogServices: body.catalogServices as { id: number; nombre: string; descripcion: string; puntos: string }[],
      servicioId: body.servicioId,
      servicioNombre: body.servicioNombre.trim(),
      puntos: body.puntos,
      kilometrajeActual: body.kilometrajeActual,
      idCanje: body.idCanje,
      cluster: body.cluster as RedemptionCluster,
    });

    return NextResponse.json({ token, ownerToken, expiresAt: session.expiresAt, status: session.status }, {
      headers: { "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0", Pragma: "no-cache" },
    });
  } catch (error) {
    console.error("service-redemption create:", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "No se pudo iniciar el canje." }, { status: 503 });
  }
}
