import { createPublicKey, verify as verifySignature } from "node:crypto";
import { address } from "@solana/kit";
import { NextResponse } from "next/server";
import { isRedemptionAddress, getServiceRedemptionSession, consumeServiceRedemptionChallenge, issueServiceRedemptionAccessToken } from "../../../../../lib/blink-redemption-store";
import { createAppClient } from "../../../../../lib/solana-client";
import { validateRedemptionIntentOnChain } from "../../../../../lib/blink-redemption-chain-validation";
import { deriveToken2022Ata } from "../../../../../lib/moto-ledger/pdas";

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

function decodeBase58(value: string): Uint8Array {
  const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let number = 0n;
  for (const char of value) {
    const digit = alphabet.indexOf(char);
    if (digit < 0) throw new Error("La dirección de wallet no es válida.");
    number = number * 58n + BigInt(digit);
  }
  const bytes: number[] = [];
  while (number > 0n) {
    bytes.unshift(Number(number & 255n));
    number >>= 8n;
  }
  for (let index = 0; index < value.length && value[index] === "1"; index++) bytes.unshift(0);
  return Uint8Array.from(bytes);
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers });
}

export async function POST(request: Request, context: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await context.params;
    const body = await request.json() as { account?: unknown; signature?: unknown };
    if (!isRedemptionAddress(body.account) || typeof body.signature !== "string") {
      return json({ error: "La prueba de wallet no es válida." }, 400);
    }

    const session = await getServiceRedemptionSession(token);
    const verifiableStatuses = new Set<string>(["waiting_customer_ready", "ready_to_prepare", "waiting_customer_selection", "waiting_customer_signature"]);
    if (!session || !verifiableStatuses.has(session.status)) {
      return json({ error: "La solicitud no está disponible para verificación." }, 409);
    }
    if (body.account !== session.walletAddress) {
      return json({ error: "Esta wallet no está vinculada al cliente de la solicitud." }, 403);
    }

    const message = await consumeServiceRedemptionChallenge(token, body.account);
    if (!message) return json({ error: "La verificación expiró o ya fue utilizada. Inténtalo nuevamente." }, 409);

    const signature = Buffer.from(body.signature, "base64");
    const publicKeyBytes = decodeBase58(body.account);
    if (signature.length !== 64 || publicKeyBytes.length !== 32) {
      return json({ error: "La firma de wallet no tiene un formato válido." }, 400);
    }

    const publicKey = createPublicKey({
      key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), Buffer.from(publicKeyBytes)]),
      format: "der",
      type: "spki",
    });
    const valid = verifySignature(null, Buffer.from(message, "utf8"), publicKey, signature);
    if (!valid) return json({ error: "La wallet no pudo demostrar que controla esta dirección." }, 403);

    const chain = createAppClient(session.cluster);
    const { service, services, mint, wallet } = await validateRedemptionIntentOnChain(chain, session);
    const [tokenAccount] = await deriveToken2022Ata(address(wallet), address(mint));
    const tokenAccountInfo = await chain.rpc.getAccountInfo(tokenAccount, { encoding: "base64" }).send();
    let pointsBalance = "0";
    if (tokenAccountInfo.value) {
      const tokenBalance = await chain.rpc.getTokenAccountBalance(tokenAccount).send();
      pointsBalance = tokenBalance.value.amount;
    }
    const [dealer, motorcycle] = await Promise.all([
      chain.registro.accounts.concesionario.fetch(address(session.concesionario)),
      chain.registro.accounts.moto.fetch(address(session.moto)),
    ]);
    const accessToken = await issueServiceRedemptionAccessToken(token, body.account);

    return json({
      verified: true,
      accessToken,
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
          motorcycle: `${motorcycle.data.marca} ${motorcycle.data.modelo}`,
          points: session.puntos,
          services,
          availableServiceIds: session.catalogServices.map((s) => s.id),
          pointsBalance,
          selectedServiceId: session.status === "waiting_customer_ready" ? null : session.servicioId,
          mileageKm: session.kilometrajeActual,
          mint: session.mint,
          cluster: session.cluster,
          expiresAt: session.expiresAt,
        },
      },
    });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "No se pudo verificar la wallet." }, 400);
  }
}
