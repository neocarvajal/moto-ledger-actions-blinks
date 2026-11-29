import { createHash, randomBytes } from "node:crypto";
import { deriveBlinkNonceAddress } from "./blink-redemption-nonce";

export type RedemptionCluster = "devnet" | "testnet" | "mainnet" | "localnet";

export type ServiceRedemptionSession = {
  owner: string;
  ownerAccessTokenHash: string;
  concesionario: string;
  cliente: string;
  venta: string;
  moto: string;
  clienteNombre: string;
  clienteCedula: string;
  walletAddress: string;
  mint: string;
  catalogServices: { id: number; nombre: string; descripcion: string; puntos: string }[];
  servicioId: number;
  servicioNombre: string;
  puntos: string;
  kilometrajeActual: string;
  idCanje: string;
  nonceAddress: string;
  lastValidBlockHeight: string;
  cluster: RedemptionCluster;
  /** Transacciones ya firmadas por el owner, indexadas por serviceId. */
  preauthorizedTransactions: Record<string, string>;
  /** Nonce durable usado por cada transacción preautorizada. */
  preauthorizedNonces: Record<string, string>;
  transaction: string | null;
  signedTransaction: string | null;
  status: "waiting_customer_ready" | "ready_to_prepare" | "waiting_customer_selection" | "waiting_customer_signature" | "signed" | "completed" | "cancelled";
  createdAt: number;
  expiresAt: number;
};

const configuredTtl = Number(process.env.SERVICE_REDEMPTION_TTL_SECONDS);
const SESSION_TTL_SECONDS = Number.isInteger(configuredTtl) && configuredTtl > 0 ? configuredTtl : 1800;
const KEY_PREFIX = "moto-ledger:service-redemption:";
const ADDRESS_PATTERN = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

function redisConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL?.replace(/\/+$/, "");
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) {
    throw new Error("El almacenamiento temporal no está configurado. Define UPSTASH_REDIS_REST_URL y UPSTASH_REDIS_REST_TOKEN.");
  }
  return { url, token };
}

async function redisCommand<T>(...command: (string | number)[]): Promise<T> {
  const { url, token } = redisConfig();
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(command),
      cache: "no-store",
    });
  } catch (error) {
    console.error("Upstash connection error:", error);
    throw new Error("No se pudo conectar con Upstash Redis.");
  }

  const payload = (await response.json()) as { result?: T; error?: string };
  if (!response.ok || payload.error) {
    console.error("Upstash Redis response:", { status: response.status, error: payload.error });
    throw new Error("Upstash Redis rechazó la operación.");
  }
  return payload.result as T;
}

function redisKey(token: string) {
  if (!/^[a-f0-9]{64}$/.test(token)) throw new Error("Solicitud de canje inválida.");
  return KEY_PREFIX + createHash("sha256").update(token).digest("hex");
}

export function isRedemptionAddress(value: unknown): value is string {
  return typeof value === "string" && ADDRESS_PATTERN.test(value);
}

export function createServiceRedemptionToken() {
  return randomBytes(32).toString("hex");
}

export function createServiceRedemptionOwnerToken() {
  return randomBytes(32).toString("hex");
}

export function hashServiceRedemptionOwnerToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function createServiceRedemptionSession(
  token: string,
  input: Omit<ServiceRedemptionSession, "preauthorizedTransactions" | "preauthorizedNonces" | "lastValidBlockHeight" | "transaction" | "signedTransaction" | "status" | "createdAt" | "expiresAt">
) {
  if (!Array.isArray(input.catalogServices) || input.catalogServices.length === 0 || input.catalogServices.length > 255 || input.catalogServices.some((item) => !Number.isInteger(item.id) || item.id < 0 || item.id > 255 || !item.nombre || item.nombre.length > 100 || !/^\d+$/.test(item.puntos) || BigInt(item.puntos) <= 0n)) {
    throw new Error("El catálogo de servicios no es válido.");
  }
  if (!Number.isInteger(input.servicioId) || input.servicioId < 0 || input.servicioId > 255) {
    throw new Error("El servicio seleccionado no es válido.");
  }
  const initialService = input.catalogServices.find((item) => item.id === input.servicioId);
  if (!initialService || initialService.nombre !== input.servicioNombre || initialService.puntos !== input.puntos) {
    throw new Error("El servicio inicial debe pertenecer al catálogo enviado.");
  }
  if (new Set(input.catalogServices.map((item) => item.id)).size !== input.catalogServices.length) {
    throw new Error("El catálogo contiene identificadores de servicio duplicados.");
  }
  if (!/^\d+$/.test(input.puntos) || BigInt(input.puntos) <= 0n) {
    throw new Error("La cantidad de puntos no es válida.");
  }
  if (!/^\d+$/.test(input.kilometrajeActual) || !/^\d+$/.test(input.idCanje)) {
    throw new Error("Los datos del canje no son válidos.");
  }
  for (const value of [input.owner, input.concesionario, input.cliente, input.venta, input.moto, input.walletAddress, input.mint, input.nonceAddress]) {
    if (!isRedemptionAddress(value)) throw new Error("La solicitud contiene una dirección inválida.");
  }

  const now = Date.now();
  const session: ServiceRedemptionSession = {
    ...input,
    preauthorizedTransactions: {},
    preauthorizedNonces: {},
    lastValidBlockHeight: "0",
    transaction: null,
    signedTransaction: null,
    status: "waiting_customer_ready",
    createdAt: now,
    expiresAt: now + SESSION_TTL_SECONDS * 1000,
  };
  const result = await redisCommand<string>(
    "SET", redisKey(token), JSON.stringify(session), "EX", String(SESSION_TTL_SECONDS), "NX"
  );
  if (result !== "OK") throw new Error("No se pudo crear la solicitud temporal de canje.");
  return session;
}

export async function getServiceRedemptionSession(token: string) {
  const raw = await redisCommand<string | null>("GET", redisKey(token));
  if (!raw) return null;
  const session = JSON.parse(raw) as ServiceRedemptionSession;
  if (session.expiresAt <= Date.now()) return null;
  return session;
}

export async function isServiceRedemptionOwnerTokenValid(token: string, ownerToken: string | null) {
  if (!ownerToken || !/^[a-f0-9]{64}$/.test(ownerToken)) return false;
  const session = await getServiceRedemptionSession(token);
  if (!session) return false;
  const digest = hashServiceRedemptionOwnerToken(ownerToken);
  return digest === session.ownerAccessTokenHash;
}

export async function createServiceRedemptionChallenge(token: string, wallet: string, message: string) {
  if (!isRedemptionAddress(wallet) || !message || message.length > 2_000) {
    throw new Error("El desafío de verificación no es válido.");
  }
  const result = await redisCommand<string>(
    "SET",
    `${redisKey(token)}:challenge:${wallet}`,
    message,
    "EX",
    "300"
  );
  if (result !== "OK") throw new Error("No se pudo crear el desafío de verificación.");
}

export async function issueServiceRedemptionAccessToken(token: string, wallet: string) {
  if (!isRedemptionAddress(wallet)) throw new Error("La wallet de verificación no es válida.");
  const accessToken = randomBytes(32).toString("hex");
  const digest = createHash("sha256").update(accessToken).digest("hex");
  await redisCommand(
    "SET",
    `${redisKey(token)}:access:${wallet}:${digest}`,
    "1",
    "EX",
    String(SESSION_TTL_SECONDS)
  );
  return accessToken;
}

export async function isServiceRedemptionAccessTokenValid(token: string, wallet: string, accessToken: string | null) {
  if (!isRedemptionAddress(wallet) || !accessToken || !/^[a-f0-9]{64}$/.test(accessToken)) return false;
  const digest = createHash("sha256").update(accessToken).digest("hex");
  const result = await redisCommand<string | null>(
    "GET",
    `${redisKey(token)}:access:${wallet}:${digest}`
  );
  return result === "1";
}

export async function consumeServiceRedemptionAccessToken(token: string, wallet: string, accessToken: string | null) {
  if (!isRedemptionAddress(wallet) || !accessToken || !/^[a-f0-9]{64}$/.test(accessToken)) return false;
  const digest = createHash("sha256").update(accessToken).digest("hex");
  const result = await redisCommand<string | null>(
    "GETDEL",
    `${redisKey(token)}:access:${wallet}:${digest}`
  );
  return result === "1";
}

export async function consumeServiceRedemptionChallenge(token: string, wallet: string) {
  if (!isRedemptionAddress(wallet)) return null;
  return redisCommand<string | null>(
    "GETDEL",
    `${redisKey(token)}:challenge:${wallet}`
  );
}

export async function claimServiceRedemptionValue(token: string, field: "transaction" | "signed" | "selection", value: string) {
  if (!value || value.length > 20_000) throw new Error("Valor de solicitud inválido.");
  const result = await redisCommand<string>(
    "SET",
    `${redisKey(token)}:${field}`,
    createHash("sha256").update(value).digest("hex"),
    "EX",
    String(SESSION_TTL_SECONDS),
    "NX"
  );
  return result === "OK";
}

export type BlinkAuthorization = {
  serviceId: number;
  transaction: string;
  nonceAddress: string;
};

/** Guarda una transacción firmada por el owner por cada servicio preautorizado. */
export async function storeBlinkPreauthorizations(token: string, authorizations: BlinkAuthorization[]) {
  const session = await getServiceRedemptionSession(token);
  if (!session) return null;
  if (!["waiting_customer_ready", "ready_to_prepare"].includes(session.status)) {
    throw new Error("El enlace ya no acepta autorizaciones del concesionario.");
  }
  if (authorizations.length === 0 || authorizations.length > 255) {
    throw new Error("La cantidad de servicios autorizados no es válida.");
  }
  const ids = authorizations.map((item) => item.serviceId);
  if (new Set(ids).size !== ids.length) {
    throw new Error("Hay servicios autorizados duplicados.");
  }

  const transactions: Record<string, string> = {};
  const nonces: Record<string, string> = {};
  for (const item of authorizations) {
    if (!Number.isInteger(item.serviceId) || item.serviceId < 0 || item.serviceId > 255 ||
        !session.catalogServices.some((service) => service.id === item.serviceId)) {
      throw new Error("Uno de los servicios autorizados no pertenece al catálogo del enlace.");
    }
    if (typeof item.transaction !== "string" || item.transaction.length < 100 ||
        item.transaction.length > 20_000 || !/^[A-Za-z0-9+/]+=*$/.test(item.transaction)) {
      throw new Error("Una de las transacciones autorizadas no es válida.");
    }
    if (!isRedemptionAddress(item.nonceAddress)) {
      throw new Error("Una de las direcciones de nonce no es válida.");
    }
    const expectedNonce = await deriveBlinkNonceAddress(session.owner, token, item.serviceId);
    if (expectedNonce !== item.nonceAddress) {
      throw new Error("El nonce durable no corresponde a este enlace y servicio.");
    }
    transactions[String(item.serviceId)] = item.transaction;
    nonces[String(item.serviceId)] = item.nonceAddress;
  }

  const next: ServiceRedemptionSession = {
    ...session,
    preauthorizedTransactions: transactions,
    preauthorizedNonces: nonces,
    transaction: null,
    signedTransaction: null,
    status: "waiting_customer_selection",
  };
  const remainingSeconds = Math.max(1, Math.ceil((next.expiresAt - Date.now()) / 1000));
  await redisCommand("SET", redisKey(token), JSON.stringify(next), "EX", remainingSeconds);
  return next;
}

/** El cliente elige uno de los servicios que el owner preautorizó al crear el enlace. */
export async function selectBlinkService(token: string, serviceId: number) {
  const session = await getServiceRedemptionSession(token);
  if (!session || session.status !== "waiting_customer_selection") {
    throw new Error("Este enlace ya no permite elegir servicio.");
  }
  if (session.transaction) throw new Error("Ya se eligió un servicio para este enlace.");
  if (!Number.isInteger(serviceId) || serviceId < 0 || serviceId > 255) {
    throw new Error("El servicio seleccionado no es válido.");
  }
  const key = String(serviceId);
  const transaction = session.preauthorizedTransactions[key];
  const nonceAddress = session.preauthorizedNonces[key];
  const service = session.catalogServices.find((item) => item.id === serviceId);
  if (!transaction || !nonceAddress || !service) {
    throw new Error("El servicio elegido no tiene una autorización válida del concesionario.");
  }
  if (!(await claimServiceRedemptionValue(token, "selection", key))) {
    throw new Error("Ya se eligió un servicio para este enlace.");
  }

  const next: ServiceRedemptionSession = {
    ...session,
    servicioId: service.id,
    servicioNombre: service.nombre,
    puntos: service.puntos,
    nonceAddress,
    transaction,
    status: "waiting_customer_signature",
  };
  const remainingSeconds = Math.max(1, Math.ceil((next.expiresAt - Date.now()) / 1000));
  await redisCommand("SET", redisKey(token), JSON.stringify(next), "EX", remainingSeconds);
  return next;
}

export async function updateServiceRedemptionSession(
  token: string,
  update: (session: ServiceRedemptionSession) => ServiceRedemptionSession
) {
  const key = redisKey(token);
  const current = await getServiceRedemptionSession(token);
  if (!current) return null;
  const next = update(current);
  const immutableFields: (keyof ServiceRedemptionSession)[] = [
    "owner", "ownerAccessTokenHash", "concesionario", "cliente", "venta", "moto", "clienteNombre", "clienteCedula",
    "walletAddress", "mint", "catalogServices", "servicioId", "servicioNombre", "puntos", "kilometrajeActual", "idCanje", "nonceAddress", "preauthorizedTransactions", "preauthorizedNonces", "cluster", "createdAt", "expiresAt",
  ];
  if (immutableFields.some((field) => next[field] !== current[field])) {
    throw new Error("No se puede modificar la intención original del canje.");
  }
  const allowedTransitions: Record<ServiceRedemptionSession["status"], ServiceRedemptionSession["status"][]> = {
    waiting_customer_ready: ["ready_to_prepare", "waiting_customer_selection", "cancelled"],
    ready_to_prepare: ["waiting_customer_selection", "cancelled"],
    waiting_customer_selection: ["waiting_customer_signature", "cancelled"],
    waiting_customer_signature: ["signed", "completed"],
    signed: ["completed", "cancelled"],
    completed: [],
    cancelled: [],
  };
  if (next.status !== current.status && !allowedTransitions[current.status].includes(next.status)) {
    throw new Error("Transición de estado de canje no permitida.");
  }
  if (!["waiting_customer_ready", "ready_to_prepare", "waiting_customer_selection"].includes(current.status) && next.transaction !== current.transaction) {
    throw new Error("La transacción autorizada no puede sustituirse.");
  }
  if (current.status !== "waiting_customer_signature" && next.signedTransaction !== current.signedTransaction) {
    throw new Error("La firma del cliente no puede sustituirse.");
  }
  const remainingSeconds = Math.max(1, Math.ceil((next.expiresAt - Date.now()) / 1000));
  await redisCommand("SET", key, JSON.stringify(next), "EX", remainingSeconds);
  return next;
}

export const serviceRedemptionSessionTtlSeconds = SESSION_TTL_SECONDS;
