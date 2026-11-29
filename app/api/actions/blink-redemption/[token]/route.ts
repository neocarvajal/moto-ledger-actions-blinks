import { NextResponse } from "next/server";
import { address } from "@solana/kit";
import { getServiceRedemptionSession, consumeServiceRedemptionAccessToken } from "../../../../lib/blink-redemption-store";
import { createAppClient } from "../../../../lib/solana-client";
import { validateRedemptionIntentOnChain } from "../../../../lib/blink-redemption-chain-validation";
import { deriveToken2022Ata } from "../../../../lib/moto-ledger/pdas";
import { decodeDurableNonceTransaction } from "../../../../lib/blink-redemption-transaction";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ACTIONS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Accept-Encoding",
  "Access-Control-Expose-Headers": "X-Action-Version, X-Blockchain-Ids, X-Blockchain-Id",
  "X-Action-Version": "2.4",
  "X-Blockchain-Ids": "solana:devnet",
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

    // Public Action metadata must not reveal customer identity, wallet, balance,
    // vehicle, service details, or the private redemption intent.
    const actionUrl = new URL(request.url);
    const proof = actionUrl.searchParams.get("proof");
    actionUrl.search = "";
    if (proof) actionUrl.searchParams.set("proof", proof);

    return json({
      type: "action",
      icon: new URL("/og-image.png", request.url).toString(),
      title: "Solicitud de canje · MotoLedger",
      description: "Solicitud temporal de fidelización MotoLedger. Conecta y verifica la wallet vinculada al cliente para consultar los detalles y continuar.",
      label: "Verificar wallet",
      cluster: session.cluster,
      disabled: session.status !== "waiting_customer_signature" || !session.transaction,
      links: {
        actions: [
          {
            type: "transaction",
            label: "Autorizar canje de puntos",
            href: actionUrl.toString(),
            parameters: [],
          },
        ],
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

    const proof = new URL(request.url).searchParams.get("proof");
    if (!(await consumeServiceRedemptionAccessToken(token, body.account, proof))) {
      return json({ error: "Primero verifica la propiedad de esta wallet en MotoLedger Trust Layer." }, 403);
    }

    const chain = createAppClient(session.cluster);
    const validated = await validateRedemptionIntentOnChain(chain, session);
    const [tokenAccount] = await deriveToken2022Ata(address(validated.wallet), address(validated.mint));
    const tokenAccountInfo = await chain.rpc.getAccountInfo(tokenAccount, { encoding: "base64" }).send();
    let pointsBalance = 0n;
    if (tokenAccountInfo.value) {
      const tokenBalance = await chain.rpc.getTokenAccountBalance(tokenAccount).send();
      pointsBalance = BigInt(tokenBalance.value.amount);
    }
    if (pointsBalance < BigInt(session.puntos)) {
      return json({ error: "El saldo de puntos cambió y ya no alcanza para este servicio." }, 409);
    }

    // Support both legacy durable-nonce and real-time blockhash transactions.
    let transaction: Awaited<ReturnType<typeof decodeDurableNonceTransaction>>["transaction"];
    try {
      const decoded = await decodeDurableNonceTransaction(session.transaction);
      transaction = decoded.transaction;
      if (session.nonceAddress && decoded.nonceAccountAddress !== session.nonceAddress) {
        return json({ error: "La transacción no usa el nonce durable autorizado para este enlace." }, 409);
      }
    } catch {
      const { getBase64Encoder, getTransactionDecoder } = await import("@solana/kit");
      transaction = getTransactionDecoder().decode(getBase64Encoder().encode(session.transaction));
    }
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
