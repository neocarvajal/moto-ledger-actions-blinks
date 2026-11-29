import {
  getAddressEncoder,
  getProgramDerivedAddress,
  getU32Encoder,
  getU64Encoder,
  getUtf8Encoder,
  type Address,
} from "@solana/kit";
import {
  findAssociatedTokenPda,
  TOKEN_2022_PROGRAM_ADDRESS,
} from "@solana-program/token-2022";
import { REGISTRO_PROGRAM_ADDRESS } from "./src/generated/programs";

const utf8 = getUtf8Encoder();
const addressEncoder = getAddressEncoder();

const seed = (value: string) => utf8.encode(value);
const key = (value: Address) => addressEncoder.encode(value);

export async function deriveRegistroGlobalPda() {
  return getProgramDerivedAddress({
    programAddress: REGISTRO_PROGRAM_ADDRESS,
    seeds: [seed("registro_global")],
  });
}

export async function deriveConcesionarioPda(
  nombreConcesionario: string,
  owner: Address
) {
  return getProgramDerivedAddress({
    programAddress: REGISTRO_PROGRAM_ADDRESS,
    seeds: [
      seed("concesionario"),
      seed(nombreConcesionario),
      key(owner),
    ],
  });
}

export async function deriveMotoPda(serial: string, concesionario: Address) {
  return getProgramDerivedAddress({
    programAddress: REGISTRO_PROGRAM_ADDRESS,
    seeds: [seed("registro_moto"), seed(serial), key(concesionario)],
  });
}

/** Shared odometer record for a motorcycle, independent from the legacy Moto layout. */
export async function deriveKilometrajeMotoPda(moto: Address) {
  return getProgramDerivedAddress({
    programAddress: REGISTRO_PROGRAM_ADDRESS,
    seeds: [seed("kilometraje_moto"), key(moto)],
  });
}

export async function deriveClientePda(owner: Address, cedulaCliente: number) {
  return getProgramDerivedAddress({
    programAddress: REGISTRO_PROGRAM_ADDRESS,
    seeds: [seed("cliente"), key(owner), getU32Encoder().encode(cedulaCliente)],
  });
}

/** One dealership-specific registration per global customer identity. */
export async function deriveAsociacionClientePda(concesionario: Address, cliente: Address) {
  return getProgramDerivedAddress({
    programAddress: REGISTRO_PROGRAM_ADDRESS,
    seeds: [seed("asociacion_cliente"), key(concesionario), key(cliente)],
  });
}

export async function deriveVentaPda(moto: Address) {
  return getProgramDerivedAddress({
    programAddress: REGISTRO_PROGRAM_ADDRESS,
    seeds: [seed("venta"), key(moto)],
  });
}

export async function deriveGarantiaPda(serial: string) {
  return getProgramDerivedAddress({
    programAddress: REGISTRO_PROGRAM_ADDRESS,
    seeds: [seed("garantia"), seed(serial)],
  });
}

export async function deriveServicioPda(moto: Address, currentServices: bigint) {
  return getProgramDerivedAddress({
    programAddress: REGISTRO_PROGRAM_ADDRESS,
    seeds: [
      seed("servicio"),
      key(moto),
      getU64Encoder().encode(currentServices),
    ],
  });
}

/** PDA that stores the loyalty configuration for a dealership. */
export async function deriveProgramaFidelidadPda(concesionario: Address) {
  return getProgramDerivedAddress({
    programAddress: REGISTRO_PROGRAM_ADDRESS,
    seeds: [seed("programa_fidelidad"), key(concesionario)],
  });
}

/** IPFS metadata references PDA for a loyalty program. */
export async function deriveMetadataFidelidadPda(programaFidelidad: Address) {
  return getProgramDerivedAddress({
    programAddress: REGISTRO_PROGRAM_ADDRESS,
    seeds: [seed("metadata_fidelidad"), key(programaFidelidad)],
  });
}

/** Mint authority PDA used to sign Token-2022 MintTo CPIs. */
export async function deriveAutoridadFidelidadPda(concesionario: Address) {
  return getProgramDerivedAddress({
    programAddress: REGISTRO_PROGRAM_ADDRESS,
    seeds: [seed("autoridad_fidelidad"), key(concesionario)],
  });
}

/** One customer-to-wallet association per MotoLedger customer account. */
export async function deriveWalletClientePda(cliente: Address) {
  return getProgramDerivedAddress({
    programAddress: REGISTRO_PROGRAM_ADDRESS,
    seeds: [seed("wallet_cliente"), key(cliente)],
  });
}

/** Unique customer wallet index scoped to one dealership. */
export async function deriveIndiceWalletConcesionarioPda(
  concesionario: Address,
  wallet: Address
) {
  return getProgramDerivedAddress({
    programAddress: REGISTRO_PROGRAM_ADDRESS,
    seeds: [
      seed("wallet_cliente_concesionario"),
      key(concesionario),
      key(wallet),
    ],
  });
}

/** One issuance record per sale, preventing duplicate loyalty rewards. */
export async function derivePuntosVentaPda(venta: Address) {
  return getProgramDerivedAddress({
    programAddress: REGISTRO_PROGRAM_ADDRESS,
    seeds: [seed("puntos_venta"), key(venta)],
  });
}

/** One initial or customized redemption catalog per dealership. */
export async function deriveCatalogoServiciosPda(concesionario: Address) {
  return getProgramDerivedAddress({
    programAddress: REGISTRO_PROGRAM_ADDRESS,
    seeds: [seed("catalogo_servicios"), key(concesionario)],
  });
}

/** Unique immutable service redemption receipt per customer and redemption nonce. */
export async function deriveCanjeServicioPda(cliente: Address, idCanje: bigint) {
  return getProgramDerivedAddress({
    programAddress: REGISTRO_PROGRAM_ADDRESS,
    seeds: [
      seed("canje_servicio"),
      key(cliente),
      getU64Encoder().encode(idCanje),
    ],
  });
}

/**
 * Derive the buyer's ATA using Token-2022. The token program is part of the
 * associated-token address seeds, so the base SPL Token address is incorrect.
 */
export async function deriveToken2022Ata(owner: Address, mint: Address) {
  return findAssociatedTokenPda({
    owner,
    mint,
    tokenProgram: TOKEN_2022_PROGRAM_ADDRESS,
  });
}

/** On-chain recognition collection configuration, unique per dealership. */
export async function deriveReconocimientoColeccionPda(concesionario: Address) {
  return getProgramDerivedAddress({
    programAddress: REGISTRO_PROGRAM_ADDRESS,
    seeds: [seed("reconocimiento_coleccion"), key(concesionario)],
  });
}
