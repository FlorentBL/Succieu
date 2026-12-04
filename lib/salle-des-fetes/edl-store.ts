import { randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import { AppError } from "../content/errors";
import { toWebp } from "../content/images";
import { dataPath, ensurePrivateDir, readJson, withLock, writeFileAtomic } from "../content/storage";
import {
  isLocked, parseContent, parseReopen, parseSignature,
  type Edl, type EdlPassage, type EdlPhoto,
} from "./edl";
import { EDL_LIMITS, type EdlKind } from "./edl-grid";
import { appendAudit, assertReservationExists } from "./store";
import type { AuditEvent } from "./types";

/**
 * État des lieux : fichiers SÉPARÉS de reservations.json (aucune migration, les réservations existantes sont intactes).
 *  DATA_DIR/salle-des-fetes/edl/<reservationId>.json  (0600) : { reservationId, entree?, sortie? }
 *  DATA_DIR/salle-des-fetes/edl-photos/<photoId>.webp  (0600) : photos, jamais sous public/
 */
const sdf = () => dataPath("salle-des-fetes");
const edlDir = () => `${sdf()}/edl`;
const photoDir = () => `${sdf()}/edl-photos`;
export const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
export const PHOTO_ID = /^[0-9a-f]{32}$/;

const edlFile = (id: string) => `${edlDir()}/${id}.json`;
const photoFile = (pid: string) => `${photoDir()}/${pid}.webp`;

const notFound = () => new AppError("not_found", "Réservation introuvable.");
const stale = () =>
  new AppError("stale_revision", "Cet état des lieux a été modifié par une autre personne ou sur un autre appareil. Rechargez-le avant de recommencer.");
const locked = () =>
  new AppError("invalid_transition", "Ce passage est signé par les deux parties : il est verrouillé. Une réouverture explicite est nécessaire pour le modifier.");

type Ev = Omit<AuditEvent, "id" | "at">;
const ev = (reservationId: string, action: AuditEvent["action"], actor: string, kind: EdlKind, detail?: string): Ev => ({
  reservationId, action, actor, before: null, after: null, passage: kind, ...(detail ? { detail } : {}),
});

async function load(id: string): Promise<Edl> {
  const raw = await readJson<Partial<Edl>>(edlFile(id), {});
  const norm = (p?: EdlPassage): EdlPassage | undefined =>
    p ? { ...p, lines: p.lines ?? {}, consignes: p.consignes ?? {}, signatures: p.signatures ?? {}, photos: p.photos ?? [], reopenings: p.reopenings ?? [] } : undefined;
  return { reservationId: id, entree: norm(raw.entree), sortie: norm(raw.sortie) };
}

/** Écriture sérialisée par réservation ; la réservation doit exister. */
async function mutate<T>(id: string, fn: (edl: Edl) => { result: T; events: Ev[] }): Promise<T> {
  if (!SAFE_ID.test(id)) throw notFound();
  await assertReservationExists(id);
  await ensurePrivateDir(sdf());
  await ensurePrivateDir(edlDir());
  const out = await withLock(edlFile(id), async () => {
    const edl = await load(id);
    const r = fn(edl);
    await writeFileAtomic(edlFile(id), JSON.stringify(edl, null, 2) + "\n", 0o600);
    await appendAudit(r.events);
    return r.result;
  });
  return out;
}

const checkRevision = (p: EdlPassage | undefined, expected: unknown) => {
  const current = p?.revision ?? 0;
  if (expected === undefined || expected === null || Number(expected) !== current) throw stale();
};

const passageOf = (edl: Edl, kind: EdlKind): EdlPassage => {
  const p = edl[kind];
  if (!p) throw new AppError("invalid_transition", "Enregistrez d'abord ce passage avant d'y ajouter une signature ou des photos.");
  return p;
};

/* ───────────── Lecture ───────────── */

export async function getEdl(id: string): Promise<Edl> {
  if (!SAFE_ID.test(id)) throw notFound();
  await assertReservationExists(id);
  return load(id);
}

/* ───────────── Écriture ───────────── */

/** Enregistre le contenu d'un passage. `revision` : 0 pour un premier enregistrement, sinon la révision lue. */
export async function saveEdl(id: string, kind: EdlKind, body: unknown, actor: string): Promise<EdlPassage> {
  const { lines, consignes } = parseContent(body);
  const revision = (body as { revision?: unknown } | null)?.revision;
  return mutate(id, (edl) => {
    const now = new Date().toISOString();
    const cur = edl[kind];
    checkRevision(cur, revision);
    if (cur && isLocked(cur)) throw locked();
    const cleared = cur ? Object.keys(cur.signatures).length : 0;
    const p: EdlPassage = {
      kind, lines, consignes,
      revision: (cur?.revision ?? 0) + 1,
      signatures: {}, // modifier le contenu invalide toute signature déjà posée
      photos: cur?.photos ?? [],
      reopenings: cur?.reopenings ?? [],
      createdAt: cur?.createdAt ?? now,
      updatedAt: now,
      updatedBy: actor,
    };
    edl[kind] = p;
    const detail = `${cur ? "modifié" : "créé"}${cleared ? `, ${cleared} signature(s) effacée(s)` : ""}`;
    return { result: p, events: [ev(id, "edl_modification", actor, kind, detail)] };
  });
}

export async function signEdl(id: string, kind: EdlKind, body: unknown, actor: string): Promise<EdlPassage> {
  const s = parseSignature(body);
  return mutate(id, (edl) => {
    const p = passageOf(edl, kind);
    checkRevision(p, s.revision);
    if (isLocked(p)) throw locked();
    const now = new Date().toISOString();
    p.signatures[s.role] = { name: s.name, at: now, png: s.png, by: actor };
    p.revision += 1;
    p.updatedAt = now;
    p.updatedBy = actor;
    const detail = `${s.role} : ${s.name}${isLocked(p) ? " (passage verrouillé)" : ""}`;
    return { result: p, events: [ev(id, "edl_signature", actor, kind, detail)] };
  });
}

/** Réouverture explicite d'un passage signé : write + confirmation + motif ; efface les signatures, journalisée. */
export async function reopenEdl(id: string, kind: EdlKind, body: unknown, actor: string): Promise<EdlPassage> {
  const r = parseReopen(body);
  return mutate(id, (edl) => {
    const p = passageOf(edl, kind);
    if (r.revision !== undefined) checkRevision(p, r.revision);
    if (!isLocked(p)) throw new AppError("invalid_transition", "Ce passage n'est pas verrouillé.");
    const now = new Date().toISOString();
    p.signatures = {};
    p.reopenings.push({ at: now, by: actor, reason: r.reason });
    p.revision += 1;
    p.updatedAt = now;
    p.updatedBy = actor;
    return { result: p, events: [ev(id, "edl_reouverture", actor, kind, `motif : ${r.reason}`)] };
  });
}

/** Ajoute une photo (WebP, orientation corrigée, sans EXIF/GPS) ; plafond EDL_LIMITS.photos par passage. */
export async function addPhoto(id: string, kind: EdlKind, file: Buffer, legend: unknown, actor: string): Promise<EdlPassage> {
  if (!SAFE_ID.test(id)) throw notFound();
  await assertReservationExists(id);
  const caption = typeof legend === "string" ? legend.replace(/\s+/g, " ").trim().slice(0, EDL_LIMITS.legend) : "";
  const webp = await toWebp(file);
  const pid = randomBytes(16).toString("hex");
  await ensurePrivateDir(sdf());
  await ensurePrivateDir(photoDir());
  await writeFileAtomic(photoFile(pid), webp, 0o600);
  try {
    return await mutate(id, (edl) => {
      const p = passageOf(edl, kind);
      if (isLocked(p)) throw locked();
      if (p.photos.length >= EDL_LIMITS.photos) {
        throw new AppError("validation_failed", `${EDL_LIMITS.photos} photos au maximum par passage.`, { fields: { photo: `${EDL_LIMITS.photos} photos au maximum.` } });
      }
      const now = new Date().toISOString();
      const photo: EdlPhoto = { id: pid, at: now, by: actor, ...(caption ? { legend: caption } : {}) };
      p.photos.push(photo);
      p.revision += 1;
      p.updatedAt = now;
      p.updatedBy = actor;
      return { result: p, events: [ev(id, "edl_photo_ajout", actor, kind, `photo ${p.photos.length}/${EDL_LIMITS.photos}`)] };
    });
  } catch (e) {
    await fs.rm(photoFile(pid), { force: true });
    throw e;
  }
}

export async function deletePhoto(id: string, kind: EdlKind, photoId: string, actor: string): Promise<EdlPassage> {
  if (!PHOTO_ID.test(photoId)) throw new AppError("not_found", "Photo introuvable.");
  const p = await mutate(id, (edl) => {
    const cur = passageOf(edl, kind);
    if (isLocked(cur)) throw locked();
    const i = cur.photos.findIndex((x) => x.id === photoId);
    if (i < 0) throw new AppError("not_found", "Photo introuvable.");
    cur.photos.splice(i, 1);
    const now = new Date().toISOString();
    cur.revision += 1;
    cur.updatedAt = now;
    cur.updatedBy = actor;
    return { result: cur, events: [ev(id, "edl_photo_suppression", actor, kind, `photo ${photoId.slice(0, 8)}`)] };
  });
  await fs.rm(photoFile(photoId), { force: true });
  return p;
}

/** Octets d'une photo, seulement si elle appartient bien à ce passage de cette réservation. */
export async function readPhoto(id: string, kind: EdlKind, photoId: string): Promise<Buffer> {
  if (!PHOTO_ID.test(photoId)) throw new AppError("not_found", "Photo introuvable.");
  const edl = await getEdl(id);
  if (!edl[kind]?.photos.some((x) => x.id === photoId)) throw new AppError("not_found", "Photo introuvable.");
  try {
    return await fs.readFile(photoFile(photoId));
  } catch {
    throw new AppError("not_found", "Photo introuvable.");
  }
}
