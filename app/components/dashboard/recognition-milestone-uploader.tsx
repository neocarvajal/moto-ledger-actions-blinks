"use client";

import { useState } from "react";
import milestone1Image from "@/assets/recognitions/milestone-1.jpg";
import milestone3Image from "@/assets/recognitions/milestone-3.jpg";
import milestone5Image from "@/assets/recognitions/milestone-5.jpg";
import type { AppClient } from "../../lib/solana-client";
import type { ClusterMoniker } from "../../lib/solana-client";
import {
  normalizeRecognitionMetadataUri,
  type RecognitionConfig,
  type RecognitionMetadata,
  type RecognitionMilestone,
} from "../../lib/moto-ledger/recognitions";

const MILESTONES: RecognitionMilestone[] = [1, 3, 5];
const DEFAULT_IMAGES = {
  1: milestone1Image,
  3: milestone3Image,
  5: milestone5Image,
};
const LABELS: Record<
  RecognitionMilestone,
  { name: string; description: string }
> = {
  1: {
    name: "PRIMERA COMPRA",
    description: "El comienzo de una gran relación",
  },
  3: { name: "CLIENTE FRECUENTE", description: "Tu confianza nos impulsa" },
  5: {
    name: "CLIENTE DESTACADO",
    description: "Una relación que merece reconocimiento",
  },
};

type UploadMode = "automatic" | "manual";

type ManualFields = {
  name: string;
  description: string;
  file: File | null;
  imageUri: string;
  metadataUri: string;
};

function defaultManualFields(milestone: RecognitionMilestone): ManualFields {
  return {
    name: LABELS[milestone].name,
    description: LABELS[milestone].description,
    file: null,
    imageUri: "",
    metadataUri: "",
  };
}

function requireHttpsUri(value: string, label: string) {
  const uri = value.trim();
  if (!/^https:\/\/\S+$/.test(uri)) {
    throw new Error(label + " debe ser una URL HTTPS pública de Pinata.");
  }
  if (uri.length > 200) {
    throw new Error(label + " supera los 200 caracteres.");
  }
  return uri;
}

export function RecognitionMilestoneUploader({
  client,
  owner,
  dealership,
  cluster,
  config,
  onSaved,
}: {
  client: AppClient;
  owner: string;
  dealership: string;
  cluster: ClusterMoniker;
  config: RecognitionConfig;
  onSaved: (config: RecognitionConfig) => Promise<void>;
}) {
  const [files, setFiles] = useState<
    Partial<Record<RecognitionMilestone, File>>
  >({});
  const [modes, setModes] = useState<
    Partial<Record<RecognitionMilestone, UploadMode>>
  >({});
  const [manual, setManual] = useState<
    Partial<Record<RecognitionMilestone, ManualFields>>
  >(() => ({
    1: defaultManualFields(1),
    3: defaultManualFields(3),
    5: defaultManualFields(5),
  }));
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");

  const getManualFields = (milestone: RecognitionMilestone) =>
    manual[milestone] ?? defaultManualFields(milestone);

  const updateManualFields = (
    milestone: RecognitionMilestone,
    patch: Partial<ManualFields>
  ) => {
    setManual((current) => ({
      ...current,
      [milestone]: {
        ...(current[milestone] ?? defaultManualFields(milestone)),
        ...patch,
      },
    }));
  };

  const resolveImageFile = async (milestone: RecognitionMilestone) => {
    const selected = files[milestone];
    if (selected) return selected;
    const image = DEFAULT_IMAGES[milestone];
    const response = await fetch(image.src);
    if (!response.ok)
      throw new Error(
        "No se pudo cargar la imagen JPG del hito " + milestone + "."
      );
    const blob = await response.blob();
    return new File([blob], "milestone-" + milestone + ".jpg", {
      type: "image/jpeg",
    });
  };

  const upload = async (
    milestone: RecognitionMilestone,
    file: File,
    overrides?: { name?: string; description?: string }
  ) => {
    if (cluster !== "devnet" && cluster !== "mainnet") {
      throw new Error(
        "La carga de metadata está disponible en Devnet y Mainnet."
      );
    }
    const name = (overrides?.name ?? LABELS[milestone].name).trim();
    const description = (
      overrides?.description ?? LABELS[milestone].description
    ).trim();
    if (name.length < 3 || name.length > 64 || description.length > 500) {
      throw new Error(
        "Revisa el nombre y la descripción del hito " + milestone + "."
      );
    }
    const timestamp = Date.now();
    const nonce = crypto.randomUUID().replaceAll("-", "");
    const network = cluster === "mainnet" ? "mainnet-beta" : "devnet";
    const message = [
      "MotoLedger IPFS metadata upload",
      "wallet:" + owner,
      "dealership:" + dealership,
      "cluster:" + network,
      "timestamp:" + timestamp,
      "nonce:" + nonce,
    ].join("\n");
    const signature = await client.wallet.signMessage(
      new TextEncoder().encode(message)
    );
    const body = new FormData();
    body.set("image", file);
    body.set("name", name);
    body.set("symbol", "ML-HITO-" + milestone);
    body.set("description", description);
    body.set("wallet", owner);
    body.set("dealership", dealership);
    body.set("cluster", network);
    body.set("timestamp", String(timestamp));
    body.set("nonce", nonce);
    body.set("signature", btoa(String.fromCharCode(...signature)));
    body.set("purpose", "milestone");
    body.set("milestone", String(milestone));
    body.set(
      "attributes",
      JSON.stringify([
        { trait_type: "Hito", value: milestone },
        { trait_type: "Plataforma", value: "MotoLedger" },
      ])
    );
    const response = await fetch("/api/ipfs/upload", { method: "POST", body });
    const result = (await response.json()) as {
      error?: string;
      imageUri: string;
      metadataUri: string;
      imageCid: string;
      metadataCid: string;
    };
    if (!response.ok)
      throw new Error(result.error || "No se pudo subir la metadata a Pinata.");
    return {
      name,
      symbol: "ML-HITO-" + milestone,
      description,
      imageUri: result.imageUri,
      metadataUri: result.metadataUri,
      imageCid: result.imageCid,
      metadataCid: result.metadataCid,
    };
  };

  const saveMilestone = async (
    milestone: RecognitionMilestone,
    baseConfig: RecognitionConfig = config,
    overrides?: { name?: string; description?: string }
  ): Promise<RecognitionConfig> => {
    const file = await resolveImageFile(milestone);
    const metadata = await upload(milestone, file, overrides);
    return {
      ...baseConfig,
      milestones: { ...(baseConfig.milestones ?? {}), [milestone]: metadata },
    };
  };

  const saveManualMilestone = async (
    milestone: RecognitionMilestone,
    baseConfig: RecognitionConfig = config
  ): Promise<RecognitionConfig> => {
    const fields = getManualFields(milestone);
    const name = fields.name.trim();
    const description = fields.description.trim();
    if (name.length < 3 || name.length > 64 || description.length > 500) {
      throw new Error(
        "Revisa el nombre y la descripción del hito " + milestone + "."
      );
    }

    let metadata: RecognitionMetadata;
    if (fields.file) {
      metadata = await upload(milestone, fields.file, { name, description });
      updateManualFields(milestone, {
        file: null,
        imageUri: metadata.imageUri,
        metadataUri: metadata.metadataUri,
      });
    } else {
      metadata = {
        name,
        symbol: "ML-HITO-" + milestone,
        description,
        imageUri: requireHttpsUri(fields.imageUri, "La URI de la imagen"),
        metadataUri: normalizeRecognitionMetadataUri(fields.metadataUri),
      };
    }

    return {
      ...baseConfig,
      milestones: { ...(baseConfig.milestones ?? {}), [milestone]: metadata },
    };
  };

  const uploadOne = async (milestone: RecognitionMilestone) => {
    setBusy(true);
    setStatus("");
    try {
      const manualMode = modes[milestone] === "manual";
      const usedFile = manualMode && Boolean(getManualFields(milestone).file);
      const next = manualMode
        ? await saveManualMilestone(milestone)
        : await saveMilestone(milestone);
      await onSaved(next);
      if (!manualMode) {
        setFiles((current) => ({ ...current, [milestone]: undefined }));
      }
      setStatus(
        manualMode && !usedFile
          ? "URI del hito " + milestone + " registrada en Solana."
          : "Metadata del hito " +
              milestone +
              " guardada en Pinata y registrada en Solana."
      );
    } catch (error) {
      setStatus(
        error instanceof Error
          ? error.message
          : "No se pudo completar la carga."
      );
    } finally {
      setBusy(false);
    }
  };

  const uploadAll = async () => {
    const missing = MILESTONES.filter(
      (milestone) =>
        !DEFAULT_IMAGES[milestone] &&
        !files[milestone] &&
        !config.milestones?.[milestone]
    );
    if (missing.length) {
      setStatus("Faltan imágenes para los hitos: " + missing.join(", ") + ".");
      return;
    }
    setBusy(true);
    setStatus("");
    try {
      let current = config;
      for (const milestone of MILESTONES) {
        if (files[milestone] || !current.milestones?.[milestone]) {
          current = await saveMilestone(milestone, current);
        }
      }
      await onSaved(current);
      setFiles({});
      setStatus(
        "Las metadata de reconocimiento quedaron cargadas y registradas en Solana."
      );
    } catch (error) {
      setStatus(
        error instanceof Error
          ? error.message
          : "No se pudo completar la carga."
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-xl border border-[#e9ebee] bg-white p-6 shadow-[0_2px_8px_rgba(24,32,40,0.025)]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[9px] font-bold tracking-[0.16em] text-[#e60012]">
            METADATA IPFS
          </p>
          <h3 className="mt-1 text-[14px] font-bold text-[#252a30]">
            Imágenes de los hitos
          </h3>
          <p className="mt-1 text-[10px] text-[#858d96]">
            Cada hito tendrá su propia imagen y JSON público en Pinata.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void uploadAll()}
          disabled={busy}
          className="rounded-lg bg-[#e60012] px-4 py-2.5 text-[10px] font-bold text-white disabled:opacity-50"
        >
          {busy ? "Subiendo…" : "Subir los tres hitos"}
        </button>
      </div>
      <div className="mt-4 grid gap-3 md:grid-cols-3">
        {MILESTONES.map((milestone) => {
          const saved = config.milestones?.[milestone];
          const mode = modes[milestone] ?? "automatic";
          const fields = getManualFields(milestone);
          const preview =
            saved?.imageUri ||
            (mode === "manual" ? fields.imageUri : "") ||
            DEFAULT_IMAGES[milestone].src;
          return (
            <div
              key={milestone}
              className="rounded-lg border border-[#edf0f2] p-3"
            >
              <div className="flex items-start justify-between gap-2">
                <p className="text-[10px] font-bold text-[#252a30]">
                  Hito {milestone} · {LABELS[milestone].name}
                </p>
                <div className="flex shrink-0 gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      setModes((current) => ({
                        ...current,
                        [milestone]: "automatic",
                      }))
                    }
                    className={
                      "rounded px-2 py-1 text-[8px] font-semibold " +
                      (mode === "automatic"
                        ? "bg-[#252a30] text-white"
                        : "border border-[#e2e5e8] text-[#68717b]")
                    }
                  >
                    Auto
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setModes((current) => ({
                        ...current,
                        [milestone]: "manual",
                      }))
                    }
                    className={
                      "rounded px-2 py-1 text-[8px] font-semibold " +
                      (mode === "manual"
                        ? "bg-[#252a30] text-white"
                        : "border border-[#e2e5e8] text-[#68717b]")
                    }
                  >
                    Manual
                  </button>
                </div>
              </div>
              <p className="mt-1 text-[9px] text-[#858d96]">
                {saved
                  ? "Metadata configurada"
                  : mode === "manual"
                    ? "Elige una imagen o pega las URI de Pinata"
                    : "JPG incluido en assets/recognitions"}
              </p>
              <div
                role="img"
                aria-label={`Imagen del hito ${milestone}: ${LABELS[milestone].name}`}
                className="mt-3 aspect-square w-full rounded-lg border border-[#edf0f2] bg-[#f7f8fa] bg-contain bg-center bg-no-repeat"
                style={{ backgroundImage: `url(${JSON.stringify(preview)})` }}
              />
              {mode === "automatic" ? (
                <div className="mt-3 space-y-2">
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(event) =>
                      setFiles((current) => ({
                        ...current,
                        [milestone]: event.target.files?.[0],
                      }))
                    }
                    className="block w-full text-[9px] text-[#68717b] file:mr-2 file:rounded-md file:border-0 file:bg-[#f2f3f5] file:px-2 file:py-1.5 file:text-[9px] file:font-semibold"
                  />
                  <button
                    type="button"
                    onClick={() => void uploadOne(milestone)}
                    disabled={busy}
                    className="rounded-md border border-[#e2e5e8] px-3 py-2 text-[9px] font-semibold text-[#555e68] disabled:opacity-40"
                  >
                    Subir solo este hito
                  </button>
                </div>
              ) : (
                <div className="mt-3 space-y-2">
                  <input
                    value={fields.name}
                    onChange={(event) =>
                      updateManualFields(milestone, {
                        name: event.target.value,
                      })
                    }
                    placeholder="Nombre del hito"
                    maxLength={64}
                    className="w-full rounded-md border border-[#e2e5e8] px-2 py-1.5 text-[9px]"
                  />
                  <textarea
                    value={fields.description}
                    onChange={(event) =>
                      updateManualFields(milestone, {
                        description: event.target.value,
                      })
                    }
                    placeholder="Descripción"
                    maxLength={500}
                    rows={2}
                    className="w-full rounded-md border border-[#e2e5e8] px-2 py-1.5 text-[9px]"
                  />
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(event) =>
                      updateManualFields(milestone, {
                        file: event.target.files?.[0] ?? null,
                      })
                    }
                    className="block w-full text-[9px] text-[#68717b] file:mr-2 file:rounded-md file:border-0 file:bg-[#f2f3f5] file:px-2 file:py-1.5 file:text-[9px] file:font-semibold"
                  />
                  <input
                    value={fields.imageUri}
                    onChange={(event) =>
                      updateManualFields(milestone, {
                        imageUri: event.target.value,
                      })
                    }
                    placeholder="URI HTTPS de la imagen en Pinata"
                    className="w-full rounded-md border border-[#e2e5e8] px-2 py-1.5 text-[9px]"
                  />
                  <input
                    value={fields.metadataUri}
                    onChange={(event) =>
                      updateManualFields(milestone, {
                        metadataUri: event.target.value,
                      })
                    }
                    placeholder="URI HTTPS del JSON en Pinata"
                    className="w-full rounded-md border border-[#e2e5e8] px-2 py-1.5 text-[9px]"
                  />
                  <p className="text-[8px] leading-snug text-[#9299a1]">
                    Selecciona una imagen para subirla con su JSON, o pega ambas
                    URI si ya están en Pinata.
                  </p>
                  <button
                    type="button"
                    onClick={() => void uploadOne(milestone)}
                    disabled={busy}
                    className="w-full rounded-md bg-[#252a30] px-3 py-2 text-[9px] font-semibold text-white disabled:opacity-40"
                  >
                    Guardar hito {milestone} en Solana
                  </button>
                </div>
              )}
              {saved?.metadataUri && (
                <a
                  href={saved.metadataUri}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 block break-all text-[9px] text-[#16845a] underline"
                >
                  Ver JSON en IPFS ↗
                </a>
              )}
            </div>
          );
        })}
      </div>
      {status && (
        <p className="mt-3 text-[10px] text-[#68717b]" role="status">
          {status}
        </p>
      )}
      <p className="mt-3 text-[9px] text-[#9299a1]">
        El modo automático usa los JPG versionados en assets/recognitions (o los
        archivos seleccionados) para los tres hitos. El modo manual permite
        completar cada hito por separado: sube tu propia imagen con su JSON
        generado o pega las URI públicas de Pinata. La wallet propietaria
        autoriza cada carga y firma la actualización de las URI en Solana.
      </p>
    </section>
  );
}
