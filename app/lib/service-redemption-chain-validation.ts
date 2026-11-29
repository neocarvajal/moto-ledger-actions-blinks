import { address } from "@solana/kit";
import type { AppClient } from "./solana-client";
import { deriveCatalogoServiciosPda, deriveProgramaFidelidadPda, deriveWalletClientePda } from "./moto-ledger/pdas";

export type RedemptionIntent = {
  owner: string;
  concesionario: string;
  cliente: string;
  venta: string;
  moto: string;
  clienteNombre: string;
  clienteCedula: string;
  walletAddress: string;
  mint: string;
  servicioId: number;
  puntos: string;
};

export async function validateRedemptionIntentOnChain(client: AppClient, intent: RedemptionIntent) {
  const [programPda] = await deriveProgramaFidelidadPda(address(intent.concesionario));
  const [catalogPda] = await deriveCatalogoServiciosPda(address(intent.concesionario));
  const [walletPda] = await deriveWalletClientePda(address(intent.cliente));
  const [program, catalog, customer, linkedWallet, dealer, sale, motorcycle] = await Promise.all([
    client.registro.accounts.programaFidelidad.fetch(programPda),
    client.registro.accounts.catalogoServicios.fetch(catalogPda),
    client.registro.accounts.cliente.fetch(address(intent.cliente)),
    client.registro.accounts.walletCliente.fetch(walletPda),
    client.registro.accounts.concesionario.fetch(address(intent.concesionario)),
    client.registro.accounts.venta.fetch(address(intent.venta)),
    client.registro.accounts.moto.fetch(address(intent.moto)),
  ]);
  const service = catalog.data.servicios.find((item) => item.id === intent.servicioId);
  if (
    dealer.data.owner !== intent.owner ||
    customer.data.owner !== intent.owner ||
    sale.data.concesionario !== intent.concesionario ||
    sale.data.cliente !== intent.cliente ||
    sale.data.moto !== intent.moto ||
    motorcycle.data.concesionario !== intent.concesionario ||
    program.data.concesionario !== intent.concesionario ||
    program.data.mint !== intent.mint ||
    catalog.data.concesionario !== intent.concesionario ||
    !service || !service.activo || service.puntos !== BigInt(intent.puntos) ||
    linkedWallet.data.cliente !== intent.cliente ||
    linkedWallet.data.wallet !== intent.walletAddress ||
    customer.data.nombreCliente !== intent.clienteNombre ||
    String(customer.data.cedulaCliente) !== intent.clienteCedula
  ) {
    throw new Error("La solicitud no coincide con los datos actuales del concesionario en Solana. No firmes esta transacción.");
  }
  return {
    service,
    services: catalog.data.servicios.filter((item) => item.activo).map((item) => ({
      id: item.id,
      nombre: item.nombre,
      descripcion: item.descripcion,
      puntos: item.puntos.toString(),
    })),
    mint: program.data.mint,
    wallet: linkedWallet.data.wallet,
  };
}
