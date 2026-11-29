"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  address,
  appendTransactionMessageInstruction,
  assertIsTransactionWithDurableNonceLifetime,
  createNoopSigner,
  createTransactionMessage,
  getBase58Decoder,
  getBase64Encoder,
  getBase64EncodedWireTransaction,
  partiallySignTransactionMessageWithSigners,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  setTransactionMessageLifetimeUsingDurableNonce,
  type Base58EncodedBytes,
  type Nonce,
  type TransactionSigner,
} from "@solana/kit";
import { useConnectedWallet } from "@solana/kit-plugin-wallet/react";
import { createSignerFromWalletAccount } from "@solana/wallet-account-signer";
import { TOKEN_2022_PROGRAM_ADDRESS } from "@solana-program/token-2022";
import {
  SYSTEM_PROGRAM_ADDRESS,
  fetchMaybeNonce,
  fetchNonce,
  getCreateAccountWithSeedInstruction,
  getInitializeNonceAccountInstruction,
} from "@solana-program/system";
import { toast } from "sonner";
import { useAppClient } from "../../lib/client-provider";
import { blinkNonceSeed, deriveBlinkNonceAddress } from "../../lib/blink-redemption-nonce";
import { fetchLatestMotorcycleMileage } from "../../lib/moto-ledger/mileage";
import { useCluster } from "../cluster-context";
import { getDeclaredRpcUrl } from "../../lib/solana-client";
import {
  deriveCanjeServicioPda,
  deriveCatalogoServiciosPda,
  deriveKilometrajeMotoPda,
  deriveProgramaFidelidadPda,
  deriveToken2022Ata,
  deriveWalletClientePda,
} from "../../lib/moto-ledger/pdas";
import { REGISTRO_PROGRAM_ADDRESS } from "../../lib/moto-ledger/src/generated/programs";
import { getClienteDecoder, getClienteDiscriminatorBytes, type Cliente } from "../../lib/moto-ledger/src/generated/accounts/cliente";
import { getVentaDecoder, getVentaDiscriminatorBytes, type Venta } from "../../lib/moto-ledger/src/generated/accounts/venta";
import { getCanjeServicioDecoder, getCanjeServicioDiscriminatorBytes, type CanjeServicio } from "../../lib/moto-ledger/src/generated/accounts/canjeServicio";
import { EstadoGarantia } from "../../lib/moto-ledger/src/generated/types/estadoGarantia";

type Customer = { address: string; data: Cliente };
type Sale = { address: string; data: Venta };
type RedemptionRecord = { address: string; data: CanjeServicio };
type SelectedSale = Sale & {
  serial: string;
  modelo: string;
  kilometrajeActual: bigint;
  garantia: {
    fechaVencimiento: bigint;
    kilometrajeMaximo: bigint;
    estado: EstadoGarantia;
  };
};
type Service = { id: number; nombre: string; descripcion: string; puntos: bigint; activo: boolean };
type Opportunity = { customerAddress: string; customerName: string; saleAddress: string; motoAddress: string; model: string; mileage: bigint; warrantyActive: boolean; wallet: string | null; balance: bigint };
type RedemptionSession = { token: string; ownerToken: string; url: string; expiresAt: number; idCanje: string; kilometrajeActual: string; status?: string };

const SESSION_STATUS_RANK: Record<string, number> = {
  waiting_customer_ready: 0,
  ready_to_prepare: 1,
  waiting_customer_selection: 2,
  waiting_customer_signature: 3,
  signed: 4,
  completed: 5,
  cancelled: 6,
};
type Receipt = { signature: string; address: string; points: bigint };

function shortAddress(value: string) {
  return value.length > 18 ? `${value.slice(0, 8)}…${value.slice(-7)}` : value;
}

function parseMileage(value: string) {
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < 0) {
    throw new Error("Introduce un kilometraje válido.");
  }
  return BigInt(value);
}

function errorDetail(value: unknown) {
  return JSON.stringify(value, (_key, item) => typeof item === "bigint" ? item.toString() : item);
}

export function BlinkRedemptionManagement({ concesionario, nombreConcesionario }: { concesionario: string; nombreConcesionario: string }) {
  const client = useAppClient();
  const connected = useConnectedWallet(client);
  const connectedAccountAddress = connected?.account.address;
  const connectedSigner = useMemo(() => {
    const baseSigner = connected?.signer;
    const account = connected?.account as ({ chains?: readonly string[]; address?: string } & Record<string, unknown>) | undefined;
    if (!baseSigner || !account?.chains) return baseSigner;
    if (account.chains[0] === "solana:devnet") return baseSigner;
    if (!account.chains.includes("solana:devnet")) return baseSigner;
    try {
      const reorderedAccount = new Proxy(account, {
        get(target, prop, receiver) {
          if (prop === "chains") {
            return ["solana:devnet", ...target.chains!.filter((c) => c !== "solana:devnet")];
          }
          return Reflect.get(target, prop, receiver);
        },
      });
      return createSignerFromWalletAccount(reorderedAccount as never, "solana:devnet");
    } catch (error) {
      console.warn("No se pudo reordenar chains del signer; usando signer original:", error);
      return baseSigner;
    }
  }, [connected?.account, connected?.signer]);
  const { cluster, declaredCluster } = useCluster();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [redemptions, setRedemptions] = useState<RedemptionRecord[]>([]);
  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [loadingOpportunities, setLoadingOpportunities] = useState(false);
  const [services, setServices] = useState<Service[]>([]);
  const [catalogReady, setCatalogReady] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState("");
  const [selectedSale, setSelectedSale] = useState("");
  const [selectedService, setSelectedService] = useState("");
  const [mileage, setMileage] = useState("");
  const [mint, setMint] = useState("");
  const [wallet, setWallet] = useState("");
  const [balance, setBalance] = useState<bigint | null>(null);
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [session, setSession] = useState<RedemptionSession | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const sendingRef = useRef(false);

  const selectedCustomerRecord = customers.find((item) => item.address === selectedCustomer) ?? null;
  const selectedSaleRecord = sales.find(
    (item) => item.address === selectedSale && item.data.cliente === selectedCustomer
  ) ?? null;
  const selectedServiceRecord = services.find((item) => String(item.id) === selectedService) ?? null;

  useEffect(() => {
    if (!showCancelConfirm) return;
    const previousBodyOverflow = document.body.style.overflow;
    const previousDocumentOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overflow = previousDocumentOverflow;
    };
  }, [showCancelConfirm]);

  const loadChainData = useCallback(async () => {
    if (!connectedAccountAddress) {
      setCustomers([]);
      setSales([]);
      setRedemptions([]);
      setServices([]);
      setCatalogReady(false);
      setLoading(false);
      return;
    }
    setLoading(true);
    setCatalogReady(false);
    try {
      const dealer = await client.registro.accounts.concesionario.fetch(address(concesionario));
      if (dealer.data.owner !== connectedAccountAddress) throw new Error("La wallet conectada no es propietaria del concesionario seleccionado.");

      const [programPda] = await deriveProgramaFidelidadPda(address(concesionario));
      const [catalogPda] = await deriveCatalogoServiciosPda(address(concesionario));

      // The loyalty mint must exist, but the redemption catalog is initialized
      // separately and may legitimately be absent on an existing program.
      const programInfo = await client.rpc.getAccountInfo(programPda, { encoding: "base64" }).send();
      if (!programInfo.value) {
        throw new Error("Este concesionario todavía no tiene un programa de fidelización Token-2022. Créalo primero en la sección de fidelización.");
      }
      const program = await client.registro.accounts.programaFidelidad.fetch(programPda);
      if (program.data.concesionario !== concesionario) {
        throw new Error("El programa de fidelización no corresponde a este concesionario.");
      }

      const catalogInfo = await client.rpc.getAccountInfo(catalogPda, { encoding: "base64" }).send();
      let activeServices: Service[] = [];
      if (catalogInfo.value) {
        const catalog = await client.registro.accounts.catalogoServicios.fetch(catalogPda);
        if (catalog.data.concesionario !== concesionario) {
          throw new Error("El catálogo de servicios no corresponde a este concesionario.");
        }
        activeServices = catalog.data.servicios.filter((item) => item.activo);
      }
      setCatalogReady(Boolean(catalogInfo.value));

      const customerDiscriminator = getBase58Decoder().decode(getClienteDiscriminatorBytes()) as Base58EncodedBytes;
      const saleDiscriminator = getBase58Decoder().decode(getVentaDiscriminatorBytes()) as Base58EncodedBytes;
      const redemptionDiscriminator = getBase58Decoder().decode(getCanjeServicioDiscriminatorBytes()) as Base58EncodedBytes;
      const ownerFilter = address(connectedAccountAddress) as Base58EncodedBytes;
      const dealerFilter = address(concesionario) as Base58EncodedBytes;
      const [customerAccounts, saleAccounts, redemptionAccounts] = await Promise.all([
        client.rpc.getProgramAccounts(REGISTRO_PROGRAM_ADDRESS, {
          encoding: "base64",
          filters: [
            { memcmp: { offset: 0n, bytes: customerDiscriminator, encoding: "base58" } },
            { memcmp: { offset: 8n, bytes: ownerFilter, encoding: "base58" } },
          ],
        }).send(),
        client.rpc.getProgramAccounts(REGISTRO_PROGRAM_ADDRESS, {
          encoding: "base64",
          filters: [
            { memcmp: { offset: 0n, bytes: saleDiscriminator, encoding: "base58" } },
            { memcmp: { offset: 8n, bytes: dealerFilter, encoding: "base58" } },
          ],
        }).send(),
        client.rpc.getProgramAccounts(REGISTRO_PROGRAM_ADDRESS, {
          encoding: "base64",
          filters: [
            { memcmp: { offset: 0n, bytes: redemptionDiscriminator, encoding: "base58" } },
            { memcmp: { offset: 8n, bytes: dealerFilter, encoding: "base58" } },
          ],
        }).send(),
      ]);
      const customerRecords: Customer[] = customerAccounts.map((item) => ({
        address: item.pubkey,
        data: getClienteDecoder().decode(getBase64Encoder().encode(item.account.data[0])),
      }));
      const redemptionRecords: RedemptionRecord[] = redemptionAccounts.map((item) => ({
        address: item.pubkey,
        data: getCanjeServicioDecoder().decode(getBase64Encoder().encode(item.account.data[0])),
      })).filter((item) => item.data.concesionario === concesionario);
      const saleRecords: Sale[] = saleAccounts.map((item) => ({
        address: item.pubkey,
        data: getVentaDecoder().decode(getBase64Encoder().encode(item.account.data[0])),
      })).filter((sale) => sale.data.concesionario === concesionario &&
        customerRecords.some((customer) => customer.address === sale.data.cliente));

      setCustomers(customerRecords.sort((a, b) => a.data.nombreCliente.localeCompare(b.data.nombreCliente)));
      setSales(saleRecords);
      setRedemptions(redemptionRecords.sort((a, b) => Number(b.data.fechaCanje - a.data.fechaCanje)));
      setServices(activeServices);
      setSelectedService((current) => activeServices.some((item) => String(item.id) === current) ? current : String(activeServices[0]?.id ?? ""));
      setMint(program.data.mint);
      setSelectedCustomer((current) => customerRecords.some((item) => item.address === current) ? current : "");
      setSelectedSale((current) => saleRecords.some((item) => item.address === current) ? current : "");
    } catch (error) {
      console.error("Blockchain redemption data:", error);
      toast.error(error instanceof Error ? error.message : "No se pudo consultar la configuración on-chain.");
    } finally {
      setLoading(false);
    }
  }, [client, concesionario, connectedAccountAddress]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadChainData();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadChainData]);

  const customerRedemptions = useMemo(
    () => redemptions.filter((item) => item.data.cliente === selectedCustomer),
    [redemptions, selectedCustomer]
  );

  const [saleDetails, setSaleDetails] = useState<SelectedSale | null>(null);
  const activeSaleDetails = saleDetails?.address === selectedSaleRecord?.address
    ? saleDetails
    : null;
  const mileageForWarranty = /^\d+$/.test(mileage) ? BigInt(mileage) : activeSaleDetails?.kilometrajeActual ?? 0n;
  const effectiveWarrantyActive = Boolean(activeSaleDetails &&
    activeSaleDetails.garantia.estado === EstadoGarantia.Activa &&
    BigInt(Math.floor(now / 1000)) <= activeSaleDetails.garantia.fechaVencimiento &&
    mileageForWarranty <= activeSaleDetails.garantia.kilometrajeMaximo);

  useEffect(() => {
    let active = true;
    if (!selectedSaleRecord) return;
    void (async () => {
      try {
        const moto = await client.registro.accounts.moto.fetch(address(selectedSaleRecord.data.moto));
        if (moto.data.concesionario !== concesionario || moto.data.garantia === undefined) throw new Error("La moto no pertenece al concesionario.");
        const warranty = await client.registro.accounts.garantia.fetch(address(moto.data.garantia));
        if (warranty.data.moto !== selectedSaleRecord.data.moto || warranty.data.concesionario !== concesionario) throw new Error("La garantía no coincide con la venta.");
        const currentMileage = await fetchLatestMotorcycleMileage(
          client,
          address(selectedSaleRecord.data.moto),
          address(concesionario)
        );
        if (active) {
          setMileage(currentMileage.toString());
          setSaleDetails({
          ...selectedSaleRecord,
          serial: moto.data.serial,
          modelo: `${moto.data.marca} ${moto.data.modelo}`,
          kilometrajeActual: currentMileage,
          garantia: {
            fechaVencimiento: warranty.data.fechaVencimiento,
            kilometrajeMaximo: warranty.data.kilometrajeMaximo,
            estado: warranty.data.estado,
          },
        });
        }
      } catch (error) {
        if (active) toast.error(error instanceof Error ? error.message : "No se pudo consultar la garantía on-chain.");
      }
    })();
    return () => { active = false; };
  }, [client, concesionario, selectedSaleRecord]);

  const loadCustomerBalance = useCallback(async () => {
    setWallet("");
    setBalance(null);
    if (!selectedCustomer || !mint) return;
    setChecking(true);
    try {
      const [walletPda] = await deriveWalletClientePda(address(selectedCustomer));
      const walletAccount = await client.registro.accounts.walletCliente.fetch(walletPda);
      if (walletAccount.data.cliente !== selectedCustomer) throw new Error("La wallet vinculada no corresponde al cliente.");
      const linkedWallet = walletAccount.data.wallet;
      setWallet(linkedWallet);
      const [ata] = await deriveToken2022Ata(address(linkedWallet), address(mint));
      const info = await client.rpc.getAccountInfo(ata, { encoding: "base64" }).send();
      if (!info.value) {
        setBalance(0n);
        return;
      }
      const tokenBalance = await client.rpc.getTokenAccountBalance(ata).send();
      setBalance(BigInt(tokenBalance.value.amount));
    } catch (error) {
      console.error("Customer token balance:", error);
      toast.error(error instanceof Error ? error.message : "No se pudo consultar el saldo Token-2022.");
    } finally {
      setChecking(false);
    }
  }, [client, selectedCustomer, mint]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadCustomerBalance();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadCustomerBalance]);

  useEffect(() => {
    let active = true;
    const ready = catalogReady && Boolean(mint) && customers.length > 0 && sales.length > 0 && services.length > 0;
    const timer = window.setTimeout(() => {
      if (!ready) {
        setOpportunities([]);
        setLoadingOpportunities(false);
        return;
      }
      setLoadingOpportunities(true);
      void (async () => {
        const rows: Opportunity[] = [];
        const nowSeconds = BigInt(Math.floor(Date.now() / 1000));
        for (const sale of sales) {
          const customer = customers.find((item) => item.address === sale.data.cliente);
          if (!customer) continue;
          try {
            const [walletPda] = await deriveWalletClientePda(address(customer.address));
            const walletAccount = await client.registro.accounts.walletCliente.fetch(walletPda);
            if (walletAccount.data.cliente !== customer.address) continue;
            const linkedWallet = walletAccount.data.wallet;
            const [ata] = await deriveToken2022Ata(address(linkedWallet), address(mint!));
            const tokenInfo = await client.rpc.getAccountInfo(ata, { encoding: "base64" }).send();
            let customerBalance = 0n;
            if (tokenInfo.value) {
              const tokenBalance = await client.rpc.getTokenAccountBalance(ata).send();
              customerBalance = BigInt(tokenBalance.value.amount);
            }
            const moto = await client.registro.accounts.moto.fetch(address(sale.data.moto));
            if (moto.data.concesionario !== concesionario || moto.data.garantia === undefined) continue;
            const warranty = await client.registro.accounts.garantia.fetch(address(moto.data.garantia));
            if (warranty.data.moto !== sale.data.moto || warranty.data.concesionario !== concesionario) continue;
            const currentMileage = await fetchLatestMotorcycleMileage(client, address(sale.data.moto), address(concesionario));
            const warrantyActive = warranty.data.estado === EstadoGarantia.Activa &&
              nowSeconds <= warranty.data.fechaVencimiento &&
              currentMileage <= warranty.data.kilometrajeMaximo;
            rows.push({
              customerAddress: customer.address,
              customerName: customer.data.nombreCliente,
              saleAddress: sale.address,
              motoAddress: sale.data.moto,
              model: `${moto.data.marca} ${moto.data.modelo}`,
              mileage: currentMileage,
              warrantyActive,
              wallet: linkedWallet,
              balance: customerBalance,
            });
          } catch (error) {
            console.warn("Blink eligibility check failed:", sale.address, error);
          }
        }
        if (active) setOpportunities(rows.filter((item) => item.balance > 0n && !item.warrantyActive && Boolean(item.wallet) && services.some((service) => service.puntos <= item.balance)));
      })().finally(() => { if (active) setLoadingOpportunities(false); });
    }, 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [client, catalogReady, mint, customers, sales, services, concesionario]);

  const authorizeRedemption = useCallback(async (input: {
    token: string;
    ownerToken: string;
    idCanje: string;
    kilometrajeActual: string;
    cliente: string;
    venta: string;
    moto: string;
    walletAddress: string;
    mint: string;
    services: { id: number; puntos: string }[];
  }) => {
    const ownerSigner = connectedSigner;
    if (!ownerSigner || !connectedAccountAddress) {
      throw new Error("Conecta la wallet propietaria del concesionario.");
    }
    if (input.services.length === 0) {
      throw new Error("El catálogo no tiene servicios disponibles para preautorizar.");
    }
    const ownerAddress = address(connectedAccountAddress);
    const km = parseMileage(input.kilometrajeActual);
    const idCanje = BigInt(input.idCanje);

    const [programaFidelidad] = await deriveProgramaFidelidadPda(address(concesionario));
    const [catalogoServicios] = await deriveCatalogoServiciosPda(address(concesionario));
    const [walletCliente] = await deriveWalletClientePda(address(input.cliente));
    const [tokenAccount] = await deriveToken2022Ata(address(input.walletAddress), address(input.mint));
    const [canjeServicio] = await deriveCanjeServicioPda(address(input.cliente), idCanje);
    const [kilometrajeMoto] = await deriveKilometrajeMotoPda(address(input.moto));
    const moto = await client.registro.accounts.moto.fetch(address(input.moto));

    const buildInstruction = (
      owner: TransactionSigner<string>,
      service: { id: number; puntos: string },
    ) => client.registro.instructions.canjearServicio({
      owner,
      wallet: createNoopSigner(address(input.walletAddress)),
      concesionario: address(concesionario),
      programaFidelidad,
      catalogoServicios,
      cliente: address(input.cliente),
      walletCliente,
      venta: address(input.venta),
      moto: address(input.moto),
      kilometrajeMoto,
      garantia: address(moto.data.garantia),
      mint: address(input.mint),
      tokenAccount,
      canjeServicio,
      tokenProgram: TOKEN_2022_PROGRAM_ADDRESS,
      servicioId: service.id,
      kilometrajeActual: km,
      idCanje,
    });

    const nonces = await Promise.all(input.services.map(async (service) => ({
      service,
      nonceAddress: await deriveBlinkNonceAddress(connectedAccountAddress, input.token, service.id),
    })));

    // Cada servicio necesita su propio nonce: un nonce account solo se puede
    // consumir una vez y las transacciones preautorizadas deben poder convivir.
    const existing = await Promise.all(nonces.map(({ nonceAddress }) =>
      fetchMaybeNonce(client.rpc, nonceAddress, { commitment: "confirmed" }),
    ));
    const rent = await client.rpc.getMinimumBalanceForRentExemption(80n).send();
    const latestBlockhash = await client.rpc.getLatestBlockhash({ commitment: "confirmed" }).send();
    for (let index = 0; index < nonces.length; index += 1) {
      if (existing[index].exists) continue;
      const { nonceAddress, service } = nonces[index];
      const buildCreationMessage = (owner: TransactionSigner<string>) => pipe(
        createTransactionMessage({ version: 0 }),
        (tx) => setTransactionMessageFeePayerSigner(owner, tx),
        (tx) => appendTransactionMessageInstruction(
          getCreateAccountWithSeedInstruction({
            payer: owner,
            newAccount: nonceAddress,
            baseAccount: owner,
            base: ownerAddress,
            seed: blinkNonceSeed(input.token, service.id),
            amount: rent,
            space: 80n,
            programAddress: SYSTEM_PROGRAM_ADDRESS,
          }),
          tx,
        ),
        (tx) => appendTransactionMessageInstruction(
          getInitializeNonceAccountInstruction({ nonceAccount: nonceAddress, nonceAuthority: ownerAddress }),
          tx,
        ),
        (tx) => setTransactionMessageLifetimeUsingBlockhash(latestBlockhash.value, tx),
      );

      const simulatedCreation = await partiallySignTransactionMessageWithSigners(
        buildCreationMessage(createNoopSigner(ownerAddress)),
      );
      const creationSimulation = await client.rpc.simulateTransaction(
        getBase64EncodedWireTransaction(simulatedCreation),
        { encoding: "base64", sigVerify: false, commitment: "confirmed" },
      ).send();
      if (creationSimulation.value.err) {
        const logs = creationSimulation.value.logs?.slice(-6).join(" | ");
        throw new Error(`No se pudo crear el nonce de ${service.id}: ${errorDetail(creationSimulation.value.err)}${logs ? ` · ${logs}` : ""}`);
      }

      const signedCreation = await partiallySignTransactionMessageWithSigners(buildCreationMessage(ownerSigner));
      const creationSignature = await client.rpc.sendTransaction(
        getBase64EncodedWireTransaction(signedCreation),
        { encoding: "base64", preflightCommitment: "confirmed", maxRetries: 3n },
      ).send();
      for (let attempt = 0; attempt < 30; attempt += 1) {
        const statuses = await client.rpc.getSignatureStatuses([creationSignature]).send();
        const status = statuses.value[0];
        if (status?.err) throw new Error(`Solana rechazó el nonce de ${service.id}: ${errorDetail(status.err)}`);
        if (status?.confirmationStatus === "confirmed" || status?.confirmationStatus === "finalized") break;
        await new Promise((resolve) => window.setTimeout(resolve, 700));
      }
    }

    const authorizations: { serviceId: number; transaction: string; nonceAddress: string }[] = [];
    for (const { service, nonceAddress } of nonces) {
      const nonceAccount = await fetchNonce(client.rpc, nonceAddress, { commitment: "confirmed" });
      const nonce = nonceAccount.data.blockhash as string as Nonce;
      const durableConfig = {
        nonce,
        nonceAccountAddress: nonceAddress,
        nonceAuthorityAddress: ownerAddress,
      };

      const simulationInstruction = await buildInstruction(createNoopSigner(ownerAddress), service);
      const simulationMessage = setTransactionMessageLifetimeUsingDurableNonce(
        durableConfig,
        pipe(
          createTransactionMessage({ version: 0 }),
          (tx) => setTransactionMessageFeePayerSigner(createNoopSigner(ownerAddress), tx),
          (tx) => appendTransactionMessageInstruction(simulationInstruction, tx),
        ),
      );
      const simulationTransaction = await partiallySignTransactionMessageWithSigners(simulationMessage);
      assertIsTransactionWithDurableNonceLifetime(simulationTransaction);
      const simulated = await client.rpc.simulateTransaction(
        getBase64EncodedWireTransaction(simulationTransaction),
        { encoding: "base64", sigVerify: false, commitment: "confirmed" },
      ).send();
      if (simulated.value.err) {
        const logs = simulated.value.logs?.slice(-6).join(" | ");
        throw new Error(`La simulación del servicio ${service.id} falló: ${errorDetail(simulated.value.err)}${logs ? ` · ${logs}` : ""}`);
      }

      const signingInstruction = await buildInstruction(ownerSigner, service);
      const message = setTransactionMessageLifetimeUsingDurableNonce(
        durableConfig,
        pipe(
          createTransactionMessage({ version: 0 }),
          (tx) => setTransactionMessageFeePayerSigner(ownerSigner, tx),
          (tx) => appendTransactionMessageInstruction(signingInstruction, tx),
        ),
      );
      const partiallySigned = await partiallySignTransactionMessageWithSigners(message);
      assertIsTransactionWithDurableNonceLifetime(partiallySigned);
      const ownerSignature = partiallySigned.signatures[ownerAddress];
      if (!ownerSignature || ownerSignature.every((byte) => byte === 0)) {
        throw new Error(`La wallet del concesionario no pudo autorizar el servicio ${service.id}.`);
      }
      authorizations.push({
        serviceId: service.id,
        transaction: getBase64EncodedWireTransaction(partiallySigned),
        nonceAddress,
      });
    }

    const response = await fetch(`/api/blink-redemption/${input.token}/authorizations`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-owner-verification": input.ownerToken },
      cache: "no-store",
      body: JSON.stringify({ authorizations }),
    });
    const payload = await response.json() as { error?: string };
    if (!response.ok) throw new Error(payload.error ?? "No se pudieron publicar las autorizaciones del enlace.");
    setSession((current) => current?.token === input.token ? { ...current, status: "waiting_customer_selection" } : current);
  }, [client, connectedAccountAddress, connectedSigner, concesionario]);

  useEffect(() => {
    if (!session) return;
    const timer = window.setInterval(() => {
      const timestamp = Date.now();
      setNow(timestamp);
      if (session.expiresAt <= timestamp) {
        setSession(null);
        setSessionError("El enlace Blink expiró. Genera uno nuevo para continuar.");
      }
    }, 1000);
    const poll = window.setInterval(() => {
      void fetch(`/api/blink-redemption/${session.token}`, {
        cache: "no-store",
        headers: { "x-owner-verification": session.ownerToken },
      })
        .then(async (response) => {
          if (!response.ok) throw new Error("La solicitud Blink expiró.");
          return response.json() as Promise<{
            status: string;
            idCanje: string;
            servicioId: number;
            puntos: string;
            cliente: string;
            walletAddress: string;
            concesionario: string;
            mint: string;
            venta: string;
            moto: string;
          }>;
        })
        .then((data) => {
          setSession((current) => {
            if (!current) return current;
            const currentRank = SESSION_STATUS_RANK[current.status ?? "waiting_customer_ready"] ?? 0;
            const nextRank = SESSION_STATUS_RANK[data.status] ?? 0;
            if (nextRank < currentRank) return current;
            return { ...current, status: data.status };
          });
          // Standard Solana Actions wallets broadcast the transaction themselves.
          // The dashboard completes the session only after finding the on-chain receipt.
          if (["waiting_customer_signature", "signed"].includes(data.status) && !sendingRef.current) {
            sendingRef.current = true;
            void (async () => {
              try {
                const idCanje = BigInt(data.idCanje);
                const [receiptPda] = await deriveCanjeServicioPda(address(data.cliente), idCanje);
                const receiptAccount = await client.registro.accounts.canjeServicio.fetch(receiptPda).catch(() => null);
                if (!receiptAccount) return;

                const receiptData = receiptAccount.data;
                if (
                  receiptData.cliente !== data.cliente ||
                  receiptData.wallet !== data.walletAddress ||
                  receiptData.concesionario !== data.concesionario ||
                  receiptData.mint !== data.mint ||
                  receiptData.idCanje !== idCanje ||
                  receiptData.servicioId !== data.servicioId ||
                  receiptData.puntos !== BigInt(data.puntos) ||
                  receiptData.venta !== data.venta ||
                  receiptData.moto !== data.moto
                ) {
                  throw new Error("El recibo on-chain no coincide con la solicitud Blink.");
                }

                const signatures = await client.rpc.getSignaturesForAddress(receiptPda, { limit: 1 }).send();
                const signature = signatures[0]?.signature;
                if (!signature) return;
                const completed = await fetch(`/api/blink-redemption/${session.token}/complete`, {
                  method: "POST",
                  cache: "no-store",
                  headers: { "x-owner-verification": session.ownerToken },
                });
                const completion = await completed.json() as { error?: string };
                if (!completed.ok) throw new Error(completion.error ?? "No se pudo cerrar la sesión Blink.");

                setReceipt({ signature, address: receiptPda, points: receiptData.puntos });
                toast.success("Canje confirmado en Solana y recibo verificado.");
                setSession(null);
                setShowCancelConfirm(false);
                await loadChainData();
                await loadCustomerBalance();
              } catch (error) {
                const message = error instanceof Error ? error.message : "No se pudo verificar el recibo del canje.";
                setSessionError(message);
                toast.error(message);
              } finally {
                sendingRef.current = false;
              }
            })();
          }
        })
        .catch((error) => toast.error(error instanceof Error ? error.message : "No se pudo consultar el estado del Blink."));
    }, 2000);
    return () => { window.clearInterval(timer); window.clearInterval(poll); };
  }, [session, client, loadChainData, loadCustomerBalance]);

  const startRedemption = async () => {
    if (cluster === "localnet") { toast.error("Los enlaces Blink requieren una red pública accesible desde el dispositivo del cliente."); return; }
    if (!connectedSigner || !connectedAccountAddress) { toast.error("Conecta la wallet propietaria del concesionario."); return; }
    if (!catalogReady || !selectedCustomerRecord || !selectedSaleRecord || !activeSaleDetails || !selectedServiceRecord || !wallet || balance === null || !mint) {
      toast.error("Selecciona un cliente con moto, catálogo cargado y wallet vinculada."); return;
    }
    if (balance <= 0n) { toast.error("El cliente no tiene puntos disponibles."); return; }
    let km: bigint;
    try {
      km = parseMileage(mileage);
      if (km < activeSaleDetails.kilometrajeActual) {
        throw new Error(`El kilometraje no puede ser inferior al último registrado (${activeSaleDetails.kilometrajeActual.toLocaleString("es-VE")} km).`);
      }
    } catch (error) { toast.error(error instanceof Error ? error.message : "Kilometraje inválido."); return; }
    const nowSeconds = BigInt(Math.floor(Date.now() / 1000));
    const warrantyCovered = activeSaleDetails.garantia.estado === EstadoGarantia.Activa &&
      nowSeconds <= activeSaleDetails.garantia.fechaVencimiento && km <= activeSaleDetails.garantia.kilometrajeMaximo;
    if (warrantyCovered) { toast.error("Este servicio aún está cubierto por la garantía. No se deben consumir puntos."); return; }

    setBusy(true); setSessionError(null);
    try {
      const entropy = new Uint32Array(1);
      crypto.getRandomValues(entropy);
      const idCanje = BigInt(Date.now()) * 1_048_576n + BigInt(entropy[0] & 0xfffff);
      const tokenBytes = new Uint8Array(32);
      crypto.getRandomValues(tokenBytes);
      const token = Array.from(tokenBytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
      const nonceAddress = await deriveBlinkNonceAddress(connectedAccountAddress, token, selectedServiceRecord.id);
      const response = await fetch("/api/blink-redemption", {
        method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
        body: JSON.stringify({
          token, nonceAddress,
          owner: connectedAccountAddress, concesionario, cliente: selectedCustomer,
          venta: selectedSaleRecord.address, moto: selectedSaleRecord.data.moto,
          clienteNombre: selectedCustomerRecord.data.nombreCliente,
          clienteCedula: String(selectedCustomerRecord.data.cedulaCliente),
          walletAddress: wallet, mint, servicioId: selectedServiceRecord.id,
          servicioNombre: selectedServiceRecord.nombre, puntos: selectedServiceRecord.puntos.toString(),
          catalogServices: services.map((service) => ({ id: service.id, nombre: service.nombre, descripcion: service.descripcion, puntos: service.puntos.toString() })),
          kilometrajeActual: km.toString(), idCanje: idCanje.toString(), cluster,
        }),
      });
      const payload = await response.json() as { token?: string; ownerToken?: string; error?: string; expiresAt?: number; status?: string };
      if (!response.ok || !payload.token || !payload.ownerToken) throw new Error(payload.error ?? "No se pudo crear el enlace Blink.");
      const publicUrl = (process.env.NEXT_PUBLIC_APP_URL || window.location.origin).replace(/\/+$/, "");
      setSession({
        token: payload.token, ownerToken: payload.ownerToken, url: `${publicUrl}/blink/${payload.token}`,
        expiresAt: payload.expiresAt ?? Date.now() + 1_800_000, idCanje: idCanje.toString(),
        kilometrajeActual: km.toString(), status: payload.status ?? "waiting_customer_ready",
      });
      setReceipt(null);
      await authorizeRedemption({
        token: payload.token,
        ownerToken: payload.ownerToken,
        idCanje: idCanje.toString(),
        kilometrajeActual: km.toString(),
        cliente: selectedCustomer,
        venta: selectedSaleRecord.address,
        moto: selectedSaleRecord.data.moto,
        walletAddress: wallet,
        mint,
        services: services.map((service) => ({ id: service.id, puntos: service.puntos.toString() })),
      });
    } catch (error) {
      console.error("Service redemption preparation:", error);
      const detail = error instanceof Error ? error.message : "No se pudo preparar el enlace Blink.";
      const walletChains = connected?.account && "chains" in connected.account ? (connected.account as { chains?: readonly string[] }).chains?.join(",") : undefined;
      const walletName = connected?.wallet && "name" in connected.wallet ? (connected.wallet as { name?: string }).name : undefined;
      const diag = [`red activa: ${cluster}`, walletName ? `wallet: ${walletName}` : null, walletChains ? `chains: ${walletChains}` : null].filter(Boolean).join(" · ");
      const message = `${detail} (${diag})`;
      setSessionError(message); toast.error(message);
    } finally { setBusy(false); }
  };

  return (
    <section className="mt-5 rounded-xl border border-[#e9ebee] bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[9px] font-bold tracking-[0.16em] text-[#e60012]">TOKEN-2022 · POSVENTA</p>
          <h3 className="mt-2 text-[14px] font-bold text-[#252a30]">Oportunidades de fidelización</h3>
          <p className="mt-1 text-[10px] text-[#858d96]">{nombreConcesionario} · Clientes con puntos disponibles y motos registradas fuera de garantía. Comparte un enlace Blink para que el cliente elija del catálogo.</p>
          <p className="mt-1 text-[10px] font-semibold text-[#68717b]">Red activa: <span className="uppercase">{cluster}</span>{cluster !== declaredCluster ? ` (declarada por RPC: ${declaredCluster})` : " (detectada por RPC/blockchain)"}</p>
          <p className="mt-0.5 text-[10px] text-[#858d96]">RPC: {getDeclaredRpcUrl().replace(/(api-key=)[^&]+/i, "$1REDACTED")}</p>
        </div>
        <button type="button" onClick={() => void loadChainData()} disabled={loading || busy} className="rounded-lg border border-[#e2e5e8] px-3 py-2 text-[10px] font-semibold text-[#424950] disabled:opacity-50">Actualizar blockchain</button>
      </div>

      {!loading && !catalogReady && <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-[10px] leading-relaxed text-amber-900">El programa Token-2022 existe, pero todavía no se ha inicializado el catálogo de servicios de este concesionario. Inicialízalo en la sección <strong>Catálogo de servicios</strong> y luego pulsa <strong>Actualizar blockchain</strong> aquí.</div>}

      {loading ? <p className="mt-4 text-xs text-[#68717b]">Consultando clientes, ventas y configuración en Solana…</p> : (
        <>
        <section className="mt-4 rounded-xl border border-[#e9ebee] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-bold text-[#252a30]">Clientes y motos elegibles</h4>
              <p className="mt-1 text-[10px] text-[#858d96]">Solo aparecen clientes con wallet vinculada, puntos disponibles y motos fuera de garantía.</p>
            </div>
            <span className="rounded-full bg-[#f3fbf6] px-3 py-1 text-[10px] font-bold text-[#168354]">{opportunities.length} elegibles</span>
          </div>
          {loadingOpportunities ? <p className="mt-3 text-[10px] text-[#68717b]">Evaluando wallets, saldos, kilometraje y garantías en Solana…</p> :
            opportunities.length === 0 ? <p className="mt-3 rounded-lg bg-[#fafbfc] p-3 text-[10px] text-[#68717b]">No hay oportunidades disponibles. Comprueba que los clientes tengan wallet vinculada y puntos, que las motos estén fuera de garantía y que exista un catálogo activo.</p> :
            <div className="mt-3 space-y-2">
              {opportunities.map((item) => (
                <div key={item.saleAddress} className={`rounded-lg border p-3 ${selectedSale === item.saleAddress ? "border-[#e60012] bg-[#fffafa]" : "border-[#e9ebee]"}`}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#252a30]">{item.customerName}</p>
                      <p className="mt-1 text-[10px] text-[#68717b]">{item.model} · {shortAddress(item.motoAddress)}</p>
                      <p className="mt-1 text-[10px] text-[#68717b]">{item.mileage.toLocaleString("es-VE")} km · Garantía no activa</p>
                      <p className="mt-1 text-[10px] font-bold text-[#168354]">{item.balance.toLocaleString("es-VE")} puntos disponibles</p>
                    </div>
                    <button type="button" disabled={Boolean(session)} onClick={() => { setSelectedCustomer(item.customerAddress); setSelectedSale(item.saleAddress); setMileage(item.mileage.toString()); setSaleDetails(null); setReceipt(null); }} className="shrink-0 rounded-lg border border-[#e2e5e8] px-3 py-2 text-[10px] font-bold text-[#424950] hover:border-[#e60012]">{selectedSale === item.saleAddress ? "Seleccionada" : "Seleccionar"}</button>
                  </div>
                </div>
              ))}
            </div>
          }
        </section>
        {selectedSaleRecord && <label className="mt-3 block text-[10px] font-semibold text-[#68717b]">Kilometraje al generar el enlace
          <input inputMode="numeric" value={mileage} onChange={(event) => setMileage(event.target.value.replace(/[^0-9]/g, ""))} disabled={Boolean(session)} placeholder="Ej. 12500" className="mt-1 w-full rounded-lg border border-[#e2e5e8] p-3 text-xs text-[#252a30] disabled:cursor-not-allowed disabled:bg-[#f7f8fa]" />
          <span className="mt-1 block text-[9px] font-normal text-[#858d96]">Se precarga la última lectura registrada. El concesionario declara la lectura al recibir la moto; el sistema no verifica físicamente el odómetro.</span>
        </label>}
        </>
      )}

      {selectedCustomerRecord && <div className="mt-4 rounded-lg bg-[#f7f8fa] p-3 text-xs">
        <div className="flex flex-wrap justify-between gap-2"><span className="text-[#68717b]">Wallet vinculada</span><strong className="font-mono text-[#252a30]">{checking ? "Consultando…" : wallet ? shortAddress(wallet) : "No vinculada"}</strong></div>
        <div className="mt-2 flex flex-wrap justify-between gap-2"><span className="text-[#68717b]">Saldo Token-2022</span><strong className="text-[#252a30]">{balance === null ? "—" : balance.toLocaleString("es-VE") + " puntos"}</strong></div>
        {activeSaleDetails && (
          <>
            <div className="mt-2 flex flex-wrap justify-between gap-2"><span className="text-[#68717b]">Moto / garantía</span><strong className="text-[#252a30]">{activeSaleDetails.modelo} · {effectiveWarrantyActive ? "Activa" : "No activa"}</strong></div>
            <div className="mt-2 flex flex-wrap justify-between gap-2"><span className="text-[#68717b]">Último kilometraje registrado</span><strong className="text-[#252a30]">{activeSaleDetails.kilometrajeActual.toLocaleString("es-VE")} km</strong></div>
          </>
        )}
      </div>}

      {selectedCustomerRecord && (
        <section className="mt-4 rounded-xl border border-[#e9ebee] bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[9px] font-bold tracking-[0.14em] text-[#e60012]">DETALLE DEL CLIENTE</p>
              <h4 className="mt-1 text-[12px] font-bold text-[#252a30]">Historial de canjes</h4>
              <p className="mt-1 text-[10px] text-[#858d96]">Servicios que este cliente ha canjeado en el concesionario.</p>
            </div>
            <span className="rounded-full bg-[#f7f8fa] px-3 py-1 text-[10px] font-semibold text-[#555e68]">{customerRedemptions.length} {customerRedemptions.length === 1 ? "canje" : "canjes"}</span>
          </div>
          {customerRedemptions.length === 0 ? (
            <p className="mt-3 rounded-lg bg-[#f7f8fa] p-3 text-[10px] text-[#858d96]">Este cliente todavía no tiene canjes registrados.</p>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[520px] text-left text-[10px]">
                <thead className="border-b border-[#eff0f2] text-[9px] font-bold tracking-wide text-[#9299a1]">
                  <tr><th className="px-2 py-2">FECHA</th><th className="px-2 py-2">SERVICIO CANJEADO</th><th className="px-2 py-2">PUNTOS</th><th className="px-2 py-2">KILOMETRAJE</th><th className="px-2 py-2">RECIBO</th></tr>
                </thead>
                <tbody>
                  {customerRedemptions.map((item) => (
                    <tr key={item.address} className="border-b border-[#f1f2f4] last:border-0">
                      <td className="whitespace-nowrap px-2 py-3 text-[#68717b]">{new Date(Number(item.data.fechaCanje) * 1000).toLocaleString("es-VE")}</td>
                      <td className="px-2 py-3 font-semibold text-[#252a30]">{item.data.servicioNombre}</td>
                      <td className="whitespace-nowrap px-2 py-3 font-semibold text-[#d90011]">-{item.data.puntos.toLocaleString("es-VE")}</td>
                      <td className="whitespace-nowrap px-2 py-3 text-[#68717b]">{item.data.kilometrajeActual.toLocaleString("es-VE")} km</td>
                      <td className="px-2 py-3"><a href={`https://explorer.solana.com/address/${item.address}?cluster=${cluster === "mainnet" ? "mainnet-beta" : cluster}`} target="_blank" rel="noopener noreferrer" className="font-semibold text-[#d90011] underline decoration-dotted underline-offset-2">Ver ↗</a></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <button type="button" onClick={() => void startRedemption()} disabled={!catalogReady || busy || loading || checking || !selectedCustomer || !selectedSale || !selectedService || !wallet || balance === null || balance <= 0n || !activeSaleDetails || !mileage || Boolean(session)} className="mt-4 w-full rounded-lg bg-[#e60012] px-4 py-3 text-[11px] font-bold text-white hover:bg-[#c90010] disabled:cursor-not-allowed disabled:opacity-50">{busy ? "Generando enlace…" : "Generar enlace Blink para el cliente"}</button>

      {session && (
        <section className="mt-4 rounded-xl border border-[#e9ebee] bg-[#fafbfc] p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-[9px] font-bold tracking-[0.16em] text-[#e60012]">ENLACE BLINK · CANJE DE SERVICIO</p>
              <h4 className="mt-1 text-[12px] font-bold text-[#252a30]">Enlace listo para enviar por WhatsApp</h4>
              <p className="mt-1 text-[10px] text-[#858d96]">{selectedCustomerRecord?.data.nombreCliente ?? "Cliente"} · {services.length} servicios preautorizados · el cliente elige uno</p>
            </div>
            <span className="rounded-full bg-white px-3 py-1 text-[10px] font-bold text-[#424950]">{session.status === "waiting_customer_selection" ? "Autorizado · esperando elección del cliente" : session.status === "waiting_customer_signature" ? "Esperando firma del cliente" : session.status === "signed" ? "Firma recibida" : session.status === "completed" ? "Completado" : session.status === "cancelled" ? "Cancelado" : "Preparando enlace…"}</span>
          </div>
          <p className="mt-3 break-all rounded-lg border border-[#e2e5e8] bg-white p-3 font-mono text-[10px] text-[#424950]">{session.url}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={() => { void navigator.clipboard.writeText(session.url).then(() => toast.success("Enlace Blink copiado."), () => toast.error("No se pudo copiar el enlace.")); }} className="rounded-lg bg-[#e60012] px-4 py-2.5 text-[10px] font-bold text-white">Copiar enlace</button>
            <a href={session.url} target="_blank" rel="noreferrer" className="rounded-lg border border-[#e2e5e8] bg-white px-4 py-2.5 text-[10px] font-bold text-[#424950] hover:bg-[#f7f8fa]">Abrir Blink ↗</a>
            {!receipt && <button type="button" onClick={() => setShowCancelConfirm(true)} disabled={session.status === "waiting_customer_signature" || session.status === "signed"} className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-[10px] font-bold text-red-700 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50">Cancelar enlace</button>}
          </div>
          {sessionError && <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-[10px] leading-relaxed text-red-700">{sessionError}</p>}
          <p className="mt-3 text-[10px] leading-relaxed text-[#68717b]">Comparte este enlace cuando quieras. El concesionario preautorizó todos los servicios activos con un nonce durable por cada uno, así que no necesita quedarse en la pantalla: el cliente abre el enlace, verifica su wallet, elige un servicio y firma cuando quiera. La aplicación valida el recibo en Solana y actualiza el estado aquí. Una vez entregada la transacción a la wallet del cliente, el enlace ya no puede cancelarse.</p>
        </section>
      )}
          {showCancelConfirm && (
            <div className="fixed inset-0 z-[70] flex items-center justify-center bg-[#171b20]/65 p-4 backdrop-blur-sm">
              <section role="alertdialog" aria-modal="true" aria-labelledby="cancel-service-redemption-title" className="w-full max-w-md overflow-hidden rounded-2xl border border-red-100 bg-white shadow-2xl">
                <div className="border-b border-red-100 bg-red-50 px-5 py-4">
                  <p className="text-[9px] font-bold tracking-[0.16em] text-red-700">CONFIRMACIÓN REQUERIDA</p>
                  <h3 id="cancel-service-redemption-title" className="mt-1 text-[16px] font-bold text-[#252a30]">¿Cancelar el canje?</h3>
                </div>
                <div className="space-y-3 p-5">
                  <p className="text-[11px] leading-relaxed text-[#535c66]">Se cerrará esta solicitud y el enlace dejará de estar disponible. Una vez entregada la transacción a la wallet del cliente, ya no puede cancelarse desde el dashboard.</p>
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setShowCancelConfirm(false)} className="rounded-lg border border-[#e2e5e8] px-4 py-2.5 text-[10px] font-semibold text-[#424950]">Volver</button>
                    <button type="button" onClick={() => { void (async () => {
                      try {
                        if (session) {
                          const response = await fetch(`/api/blink-redemption/${session.token}`, { method: "DELETE", cache: "no-store", headers: { "x-owner-verification": session.ownerToken } });
                          const payload = await response.json() as { error?: string };
                          if (!response.ok) throw new Error(payload.error ?? "No se pudo cancelar el enlace.");
                        }
                        setSession(null); setShowCancelConfirm(false); setSessionError(null);
                      } catch (error) { toast.error(error instanceof Error ? error.message : "No se pudo cancelar el enlace Blink."); }
                    })(); }} className="rounded-lg bg-red-600 px-4 py-2.5 text-[10px] font-bold text-white hover:bg-red-700">Sí, cancelar solicitud</button>
                  </div>
                </div>
              </section>
            </div>
          )}



      {receipt && <div className="mt-4 rounded-lg border border-[#ccebdc] bg-[#f3fbf6] p-4 text-xs">
        <p className="font-bold text-[#168451]">Canje confirmado en blockchain</p>
        <p className="mt-1 text-[#424950]">{receipt.points.toLocaleString("es-VE")} puntos quemados.</p>
        <p className="mt-2 break-all font-mono text-[10px] text-[#68717b]">Recibo: {receipt.address}</p>
        <a className="mt-2 inline-block text-[10px] font-semibold text-[#d90011] underline" href={`https://explorer.solana.com/tx/${receipt.signature}?cluster=${cluster === "mainnet" ? "mainnet-beta" : cluster}`} target="_blank" rel="noreferrer">Ver transacción confirmada ↗</a>
      </div>}
    </section>
  );
}
