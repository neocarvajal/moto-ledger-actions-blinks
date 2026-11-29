import { NextResponse } from "next/server";
import {
  address,
  getBase64Encoder,
  getTransactionDecoder,
} from "@solana/kit";
import { getServiceRedemptionSession } from "../../../../../lib/service-redemption-store";
import { createAppClient } from "../../../../../lib/solana-client";
import { validateRedemptionIntentOnChain } from "../../../../../lib/service-redemption-chain-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ACTIONS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Accept-Encoding",
  "Access-Control-Expose-Headers": "X-Action-Version, X-Blockchain-Ids, X-Blockchain-Id",
  "X-Action-Version": "2.4",
  "X-Blockchain-Ids": "solana:devnet,solana:testnet,solana:mainnet",
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
};

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: ACTIONS_HEADERS });
}

function hasSignature(value: Uint8Array | null | undefined) {
  return Boolean(value && value.some((byte) => byte !== 0));
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: ACTIONS_HEADERS });
}

export async function GET(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await context.params;
    const session = await getServiceRedemptionSession(token);
    if (!session || session.status === "cancelled" || session.status === "completed") {
      return json({ error: "Este canje no está disponible." }, 404);
    }

    const chain = createAppClient(session.cluster);
    const { service } = await validateRedemptionIntentOnChain(chain, session);
    const dealer = await chain.registro.accounts.concesionario.fetch(address(session.concesionario));

    const endpoint = new URL(request.url);
    endpoint.search = "";
    const actionUrl = endpoint.toString();
    const baseUrl = new URL(request.url).origin;

    return json({
      type: "action",
      icon: `${baseUrl}/og-image.png`,
      title: `Canjear ${session.servicioNombre} · MotoLedger`,
      description: `Canje de ${session.puntos} puntos en ${dealer.data.nombreConcesionario}. Revisa el concesionario, el servicio y la wallet vinculada antes de firmar.`,
      label: "Autorizar canje",
      disabled: session.status !== "waiting_customer_signature" || !session.transaction,
      links: {
        actions: [
          {
            type: "transaction",
            label: "Firmar canje de puntos",
            href: actionUrl,
            parameters: [],
          },
        ],
      },
      // Public verification context only. Never expose the customer's full ID.
      trust: {
        dealership: {
          name: dealer.data.nombreConcesionario,
          account: session.concesionario,
          owner: session.owner,
        },
        customer: {
          name: session.clienteNombre,
          idMasked: session.clienteCedula.length > 4
            ? `${"*".repeat(Math.max(0, session.clienteCedula.length - 4))}${session.clienteCedula.slice(-4)}`
            : "****",
          wallet: session.walletAddress,
        },
        redemption: {
          service: service.nombre,
          points: session.puntos,
          mileageKm: session.kilometrajeActual,
          mint: session.mint,
          cluster: session.cluster,
          expiresAt: session.expiresAt,
        },
      },
    });
  } catch {
    return json({ error: "No se pudo consultar la solicitud de canje." }, 400);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await context.params;
    const body = (await request.json()) as { account?: unknown };
    if (typeof body.account !== "string") {
      return json({ error: "La wallet que solicita la transacción no es válida." }, 400);
    }

    const session = await getServiceRedemptionSession(token);
    if (
      !session ||
      session.status !== "waiting_customer_signature" ||
      !session.transaction ||
      session.expiresAt <= Date.now()
    ) {
      return json({ error: "El canje todavía no está preparado para firma o ya expiró." }, 409);
    }

    if (body.account !== session.walletAddress) {
      return json({ error: "La wallet conectada no coincide con la wallet vinculada al cliente en MotoLedger." }, 403);
    }

    const chain = createAppClient(session.cluster);
    await validateRedemptionIntentOnChain(chain, session);

    const transaction = getTransactionDecoder().decode(
      getBase64Encoder().encode(session.transaction),
    );
    if (
      !hasSignature(transaction.signatures[address(session.owner)]) ||
      hasSignature(transaction.signatures[address(session.walletAddress)])
    ) {
      return json({ error: "La transacción no tiene la autorización válida del concesionario o ya contiene una firma de cliente." }, 409);
    }

    return json({
      transaction: session.transaction,
      message: "Revisa los datos y firma para autorizar la quema de puntos.",
    });
  } catch (error) {
    return json({
      error: error instanceof Error
        ? error.message
        : "No se pudo preparar la transacción de canje.",
    }, 400);
  }
}
