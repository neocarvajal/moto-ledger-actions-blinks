import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { isRedemptionAddress, getServiceRedemptionSession, createServiceRedemptionChallenge } from "../../../../../../lib/blink-redemption-store";
import { createAppClient } from "../../../../../../lib/solana-client";
import { validateRedemptionIntentOnChain } from "../../../../../../lib/blink-redemption-chain-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
};

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers });
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers });
}

export async function POST(request: Request, context: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await context.params;
    const body = await request.json() as { account?: unknown };
    if (!isRedemptionAddress(body.account)) {
      return json({ error: "La dirección de wallet no es válida." }, 400);
    }

    const session = await getServiceRedemptionSession(token);
    const verifiableStatuses = new Set<string>(["waiting_customer_ready", "ready_to_prepare", "waiting_customer_selection", "waiting_customer_signature"]);
    if (!session || !verifiableStatuses.has(session.status)) {
      return json({ error: "La solicitud no está disponible para verificación." }, 409);
    }
    if (body.account !== session.walletAddress) {
      return json({ error: "Esta wallet no está vinculada al cliente de la solicitud." }, 403);
    }

    const chain = createAppClient(session.cluster);
    await validateRedemptionIntentOnChain(chain, session);

    const nonce = randomBytes(32).toString("hex");
    const message = [
      "MotoLedger Trust Layer wallet verification",
      `Request: ${token}`,
      `Wallet: ${body.account}`,
      `Nonce: ${nonce}`,
      `Expires: ${new Date(Date.now() + 60_000).toISOString()}`,
      "This signature only verifies wallet ownership. It does not authorize a token transfer or service redemption.",
    ].join("\n");

    await createServiceRedemptionChallenge(token, body.account, message);
    return json({ message });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "No se pudo iniciar la verificación." }, 400);
  }
}
