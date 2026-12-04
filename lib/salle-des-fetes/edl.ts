/** État des lieux : types et logique pure (sans accès disque, importable côté client). */
import { AppError } from "../content/errors";
import { EDL_CONSIGNE_IDS, EDL_KINDS, EDL_LIMITS, EDL_LINE_IDS, PROPRETE, type EdlKind, type Proprete } from "./edl-grid";

export type EdlLine = { proprete?: Proprete; observations?: string };
export type SignRole = "locataire" | "commune";
export const SIGN_ROLES: readonly SignRole[] = ["locataire", "commune"];
export const SIGN_ROLE_LABEL: Record<SignRole, string> = { locataire: "Locataire", commune: "Responsable communal" };

/** Signature à l'écran : PNG en base64 (sans préfixe « data: »), nom du signataire, horodatage. */
export type EdlSignature = { name: string; at: string; png: string; by: string };
export type EdlPhoto = { id: string; at: string; by: string; legend?: string };
export type EdlReopening = { at: string; by: string; reason: string };

export type EdlPassage = {
  kind: EdlKind;
  /** Anti-écrasement, propre au passage ; incrémentée à chaque modification, signature, photo ou réouverture. */
  revision: number;
  lines: Record<string, EdlLine>;
  consignes: Record<string, boolean>;
  signatures: Partial<Record<SignRole, EdlSignature>>;
  photos: EdlPhoto[];
  reopenings: EdlReopening[];
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
};

export type Edl = { reservationId: string; entree?: EdlPassage; sortie?: EdlPassage };

/** Verrouillé = signé par les deux parties. */
export const isLocked = (p?: EdlPassage): boolean => !!p && !!p.signatures.locataire && !!p.signatures.commune;

export type PassageState = "absent" | "brouillon" | "une_signature" | "signe";
export function passageState(p?: EdlPassage): PassageState {
  if (!p) return "absent";
  if (isLocked(p)) return "signe";
  return p.signatures.locataire || p.signatures.commune ? "une_signature" : "brouillon";
}
export const STATE_LABEL: Record<PassageState, string> = {
  absent: "à faire",
  brouillon: "brouillon",
  une_signature: "signature partielle",
  signe: "signé",
};
export const progress = (e?: Edl): Record<EdlKind, PassageState> => ({ entree: passageState(e?.entree), sortie: passageState(e?.sortie) });

export const isKind = (v: unknown): v is EdlKind => (EDL_KINDS as readonly unknown[]).includes(v);

const fail = (message: string, fields?: Record<string, string>): never => {
  throw new AppError("validation_failed", message, fields ? { fields } : undefined);
};

/** Valide le contenu (lignes et consignes) : clés connues, valeurs bornées. Les lignes vides sont omises. */
export function parseContent(body: unknown): { lines: Record<string, EdlLine>; consignes: Record<string, boolean> } {
  const b = (body ?? {}) as { lines?: unknown; consignes?: unknown };
  const lines: Record<string, EdlLine> = {};
  const consignes: Record<string, boolean> = {};
  if (b.lines !== undefined && (typeof b.lines !== "object" || b.lines === null || Array.isArray(b.lines))) fail("Lignes invalides.", { lines: "Format invalide." });
  if (b.consignes !== undefined && (typeof b.consignes !== "object" || b.consignes === null || Array.isArray(b.consignes))) fail("Consignes invalides.", { consignes: "Format invalide." });
  for (const [id, raw] of Object.entries((b.lines ?? {}) as Record<string, unknown>)) {
    if (!EDL_LINE_IDS.includes(id)) fail("Ligne inconnue.", { [`lines.${id}`]: "Ligne inconnue." });
    if (typeof raw !== "object" || raw === null) fail("Ligne invalide.", { [`lines.${id}`]: "Format invalide." });
    const r = raw as { proprete?: unknown; observations?: unknown };
    const line: EdlLine = {};
    if (r.proprete !== undefined && r.proprete !== null && r.proprete !== "") {
      if (!(PROPRETE as readonly unknown[]).includes(r.proprete)) fail("Propreté invalide.", { [`lines.${id}`]: "Choisissez Bonne ou Mauvaise." });
      line.proprete = r.proprete as Proprete;
    }
    if (r.observations !== undefined && r.observations !== null) {
      if (typeof r.observations !== "string") fail("Observation invalide.", { [`lines.${id}`]: "Texte attendu." });
      const t = (r.observations as string).replace(/\r\n?/g, "\n").trim();
      if (t.length > EDL_LIMITS.observations) fail("Observation trop longue.", { [`lines.${id}`]: `${EDL_LIMITS.observations} caractères maximum.` });
      if (t) line.observations = t;
    }
    if (line.proprete || line.observations) lines[id] = line;
  }
  for (const [id, v] of Object.entries((b.consignes ?? {}) as Record<string, unknown>)) {
    if (!EDL_CONSIGNE_IDS.includes(id)) fail("Consigne inconnue.", { [`consignes.${id}`]: "Consigne inconnue." });
    if (typeof v !== "boolean") fail("Consigne invalide.", { [`consignes.${id}`]: "Case à cocher attendue." });
    if (v === true) consignes[id] = true;
  }
  return { lines, consignes };
}

/* ───────────── Signature : validation du PNG ───────────── */

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Lit largeur/hauteur dans l'en-tête IHDR ; null si ce n'est pas un PNG plausible. */
export function pngSize(buf: Uint8Array): { width: number; height: number } | null {
  if (buf.length < 33 || !PNG_MAGIC.every((x, i) => buf[i] === x)) return null;
  const t = String.fromCharCode(...buf.subarray(12, 16));
  if (t !== "IHDR") return null;
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  return { width: dv.getUint32(16), height: dv.getUint32(20) };
}

export type SignatureInput = { role: SignRole; name: string; png: string; revision?: number };

/** Valide le corps d'une signature ; renvoie le PNG en base64 nu. Type vérifié par signature d'octets, taille bornée. */
export function parseSignature(body: unknown): SignatureInput {
  const b = (body ?? {}) as { role?: unknown; name?: unknown; png?: unknown; revision?: unknown };
  if (!(SIGN_ROLES as readonly unknown[]).includes(b.role)) fail("Signataire invalide.", { role: "Locataire ou responsable communal." });
  const name = typeof b.name === "string" ? b.name.replace(/\s+/g, " ").trim() : "";
  if (name.length < EDL_LIMITS.nameMin || name.length > EDL_LIMITS.nameMax) {
    fail("Nom du signataire requis.", { name: `Nom du signataire : ${EDL_LIMITS.nameMin} à ${EDL_LIMITS.nameMax} caractères.` });
  }
  if (typeof b.png !== "string") return fail("Signature manquante.", { png: "Signature requise." }) as never;
  const b64 = b.png.replace(/^data:image\/png;base64,/, "");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64) || b64.length % 4 !== 0) fail("Signature illisible.", { png: "Signature illisible (PNG attendu)." });
  if (b64.length > Math.ceil((EDL_LIMITS.signatureBytes * 4) / 3) + 4) throw new AppError("payload_too_large", "Signature trop volumineuse.");
  const buf = Buffer.from(b64, "base64");
  if (buf.length > EDL_LIMITS.signatureBytes) throw new AppError("payload_too_large", "Signature trop volumineuse.");
  const size = pngSize(buf);
  if (!size) throw new AppError("unsupported_media", "La signature doit être une image PNG.");
  if (size.width < 50 || size.height < 20 || size.width > EDL_LIMITS.signatureMaxSide || size.height > EDL_LIMITS.signatureMaxSide) {
    fail("Dimensions de signature invalides.", { png: "Dimensions de signature invalides." });
  }
  const revision = b.revision === undefined || b.revision === null ? undefined : Number(b.revision);
  return { role: b.role as SignRole, name, png: b64, revision };
}

export function parseReopen(body: unknown): { reason: string; confirm: boolean; revision?: number } {
  const b = (body ?? {}) as { reason?: unknown; confirm?: unknown; revision?: unknown };
  const reason = typeof b.reason === "string" ? b.reason.replace(/\s+/g, " ").trim() : "";
  if (reason.length < EDL_LIMITS.reasonMin || reason.length > EDL_LIMITS.reasonMax) {
    fail("Motif requis.", { reason: `Motif de la réouverture : ${EDL_LIMITS.reasonMin} à ${EDL_LIMITS.reasonMax} caractères.` });
  }
  if (b.confirm !== true) fail("Confirmation requise.", { confirm: "Confirmez la réouverture (les signatures seront effacées)." });
  return { reason, confirm: true, revision: b.revision === undefined || b.revision === null ? undefined : Number(b.revision) };
}

/* ───────────── Écarts entrée → sortie ───────────── */

export type Gap = { ecart: boolean; degradation: boolean; nouvelleObservation: boolean };

/**
 * Écart d'une ligne : état dégradé (pas « mauvaise » à l'entrée, « mauvaise » à la sortie) ou observation
 * nouvelle ou modifiée à la sortie. Sans état d'entrée, une sortie « mauvaise » ou observée est un écart.
 */
export function lineGap(entree: EdlLine | undefined, sortie: EdlLine | undefined): Gap {
  const degradation = sortie?.proprete === "mauvaise" && entree?.proprete !== "mauvaise";
  const nouvelleObservation = !!sortie?.observations && sortie.observations !== (entree?.observations ?? "");
  return { ecart: degradation || nouvelleObservation, degradation, nouvelleObservation };
}

export function diffPassages(entree: EdlPassage | undefined, sortie: EdlPassage | undefined): Record<string, Gap> {
  const out: Record<string, Gap> = {};
  if (!sortie) return out;
  for (const id of EDL_LINE_IDS) {
    const g = lineGap(entree?.lines[id], sortie.lines[id]);
    if (g.ecart) out[id] = g;
  }
  return out;
}

/** Ne retire jamais les signatures ni le contenu d'un autre passage : copie sans PNG pour le journal et les listes. */
export const withoutImages = (p: EdlPassage): Omit<EdlPassage, "signatures"> & { signatures: Partial<Record<SignRole, Omit<EdlSignature, "png">>> } => ({
  ...p,
  signatures: Object.fromEntries(Object.entries(p.signatures).map(([k, s]) => [k, { name: s.name, at: s.at, by: s.by }])),
});
