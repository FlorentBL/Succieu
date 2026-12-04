import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import sharp from "sharp";
import { AppError } from "../content/errors";
import { diffPassages, isLocked, lineGap, parseContent, parseReopen, parseSignature, pngSize, progress, type EdlPassage } from "./edl";
import { EDL_CONSIGNES, EDL_LIMITS, EDL_LINE_IDS, EDL_SECTIONS } from "./edl-grid";
import { addPhoto, deletePhoto, getEdl, readPhoto, reopenEdl, saveEdl, signEdl } from "./edl-store";
import { createReservation, listReservations, readAudit, reservationsFile } from "./store";

let dir: string;
before(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "succieu-sdf-edl-"));
  process.env.DATA_DIR = dir;
});
after(() => fs.rm(dir, { recursive: true, force: true }));
beforeEach(() => fs.rm(path.join(dir, "salle-des-fetes"), { recursive: true, force: true }));

const code = async (fn: () => unknown): Promise<string> => {
  try {
    await fn();
    return "ok";
  } catch (e) {
    if (e instanceof AppError) return e.code;
    throw e;
  }
};

const base = { startDate: "2031-05-10", endDate: "2031-05-11", roomTypes: ["grande"], name: "Alice Fictive", phone: "0600000000", email: "alice@example.org", address: "1 rue X", postalCity: "07300 Succieu", purpose: "Repas", depositPaid: "non", balancePaid: "non", balanceAtKeys: "oui", keyHandover: "veille" };
const newRes = () => createReservation({ ...base, status: "confirmee" }, "test");

async function png(w = 300, h = 120): Promise<string> {
  const buf = await sharp({ create: { width: w, height: h, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 0 } } }).png().toBuffer();
  return buf.toString("base64");
}
async function jpeg(): Promise<Buffer> {
  return sharp({ create: { width: 800, height: 600, channels: 3, background: "#468" } }).jpeg().toBuffer();
}

test("grille : libellés de la fiche, clés uniques et stables", () => {
  assert.deepEqual(EDL_SECTIONS.map((s) => s.label), ["Salle", "Entrée", "Cuisine", "Sanitaire", "Local technique"]);
  assert.equal(EDL_LINE_IDS.length, 3 + 4 + 9 + 1 + 5);
  assert.equal(new Set(EDL_LINE_IDS).size, EDL_LINE_IDS.length);
  assert.ok(EDL_LINE_IDS.includes("cuisine.sols") && EDL_LINE_IDS.includes("local-technique.wc-femme"));
  assert.equal(EDL_CONSIGNES.length, 8);
  assert.equal(EDL_CONSIGNES.find((c) => c.key === "extincteurs")?.warning, "ATTENTION : à ne pas les déplomber");
});

test("parseContent : clés connues, valeurs bornées, lignes vides omises", () => {
  const ok = parseContent({
    lines: { "salle.sols": { proprete: "bonne", observations: "  RAS \r\n" }, "salle.murs": { observations: "  " } },
    consignes: { lumieres: true, portes: false },
  });
  assert.deepEqual(ok.lines, { "salle.sols": { proprete: "bonne", observations: "RAS" } });
  assert.deepEqual(ok.consignes, { lumieres: true });
  assert.throws(() => parseContent({ lines: { "salle.inconnue": { proprete: "bonne" } } }), AppError);
  assert.throws(() => parseContent({ lines: { "salle.sols": { proprete: "moyenne" } } }), AppError);
  assert.throws(() => parseContent({ lines: { "salle.sols": { observations: "x".repeat(EDL_LIMITS.observations + 1) } } }), AppError);
  assert.throws(() => parseContent({ consignes: { inconnue: true } }), AppError);
  assert.throws(() => parseContent({ consignes: { lumieres: "oui" } }), AppError);
});

test("écarts entrée → sortie : dégradation et nouvelle observation", () => {
  assert.deepEqual(lineGap({ proprete: "bonne" }, { proprete: "mauvaise" }), { ecart: true, degradation: true, nouvelleObservation: false });
  assert.equal(lineGap({ proprete: "mauvaise" }, { proprete: "mauvaise" }).ecart, false, "déjà mauvaise à l'entrée");
  assert.equal(lineGap({ proprete: "bonne" }, { proprete: "bonne" }).ecart, false);
  assert.equal(lineGap({ proprete: "mauvaise", observations: "tache" }, { proprete: "mauvaise", observations: "tache" }).ecart, false);
  assert.equal(lineGap({ proprete: "bonne" }, { proprete: "bonne", observations: "verre cassé" }).nouvelleObservation, true);
  assert.equal(lineGap(undefined, { proprete: "mauvaise" }).ecart, true);
  assert.equal(lineGap({ proprete: "mauvaise" }, { proprete: "bonne" }).ecart, false, "amélioration");
  const mk = (lines: EdlPassage["lines"]) => ({ lines, consignes: {}, signatures: {}, photos: [], reopenings: [] }) as unknown as EdlPassage;
  const d = diffPassages(mk({ "salle.sols": { proprete: "bonne" }, "bar.x": {} }), mk({ "salle.sols": { proprete: "mauvaise" }, "salle.murs": { proprete: "bonne" } }));
  assert.deepEqual(Object.keys(d), ["salle.sols"]);
});

test("signature : PNG borné et validé (type par octets, taille, dimensions, nom)", async () => {
  const good = await png();
  const s = parseSignature({ role: "locataire", name: "  Alice   Fictive ", png: `data:image/png;base64,${good}`, revision: 3 });
  assert.equal(s.name, "Alice Fictive");
  assert.equal(s.png, good);
  assert.equal(s.revision, 3);
  assert.deepEqual(pngSize(Buffer.from(good, "base64")), { width: 300, height: 120 });
  assert.throws(() => parseSignature({ role: "tiers", name: "Al", png: good }), AppError);
  assert.throws(() => parseSignature({ role: "commune", name: "A", png: good }), AppError);
  assert.throws(() => parseSignature({ role: "commune", name: "Al", png: "!!pas du base64!!" }), AppError);
  const jpg = (await jpeg()).toString("base64");
  assert.equal(await code(() => parseSignature({ role: "commune", name: "Al", png: jpg })), "unsupported_media");
  assert.equal(await code(() => parseSignature({ role: "commune", name: "Al", png: Buffer.from("<svg onload=alert(1)>".repeat(5)).toString("base64") })), "unsupported_media");
  const big = Buffer.concat([Buffer.from(good, "base64"), Buffer.alloc(EDL_LIMITS.signatureBytes)]).toString("base64");
  assert.equal(await code(() => parseSignature({ role: "commune", name: "Al", png: big })), "payload_too_large");
  const wide = await png(5000, 100);
  assert.throws(() => parseSignature({ role: "commune", name: "Al", png: wide }), AppError);
});

test("parseReopen : confirmation et motif obligatoires", () => {
  assert.throws(() => parseReopen({ reason: "erreur de saisie" }), AppError);
  assert.throws(() => parseReopen({ confirm: true, reason: "ok" }), AppError);
  assert.equal(parseReopen({ confirm: true, reason: "erreur de saisie" }).reason, "erreur de saisie");
});

test("cycle complet : brouillon, signatures, verrouillage, réouverture journalisée", async () => {
  const r = await newRes();
  assert.deepEqual(progress(await getEdl(r.id)), { entree: "absent", sortie: "absent" });
  let p = await saveEdl(r.id, "entree", { revision: 0, lines: { "salle.sols": { proprete: "bonne" } }, consignes: { lumieres: true } }, "Richard");
  assert.equal(p.revision, 1);
  assert.equal(progress(await getEdl(r.id)).entree, "brouillon");
  // révision périmée ou absente
  assert.equal(await code(() => saveEdl(r.id, "entree", { revision: 0, lines: {} }, "x")), "stale_revision");
  assert.equal(await code(() => saveEdl(r.id, "entree", { lines: {} }, "x")), "stale_revision");
  p = await signEdl(r.id, "entree", { role: "locataire", name: "Alice Fictive", png: await png(), revision: p.revision }, "Richard");
  assert.equal(progress(await getEdl(r.id)).entree, "une_signature");
  assert.equal(await code(async () => signEdl(r.id, "entree", { role: "commune", name: "Richard", png: await png(), revision: 1 }, "R")), "stale_revision");
  p = await signEdl(r.id, "entree", { role: "commune", name: "Richard", png: await png(), revision: p.revision }, "Richard");
  assert.ok(isLocked(p));
  assert.equal(progress(await getEdl(r.id)).entree, "signe");
  // verrouillé : plus de modification, signature, photo
  assert.equal(await code(() => saveEdl(r.id, "entree", { revision: p.revision, lines: {} }, "x")), "invalid_transition");
  assert.equal(await code(async () => signEdl(r.id, "entree", { role: "locataire", name: "Al", png: await png(), revision: p.revision }, "x")), "invalid_transition");
  assert.equal(await code(async () => addPhoto(r.id, "entree", await jpeg(), "", "x")), "invalid_transition");
  // réouverture : confirmation, motif ; efface les signatures
  assert.equal(await code(() => reopenEdl(r.id, "entree", { reason: "erreur de saisie" }, "x")), "validation_failed");
  p = await reopenEdl(r.id, "entree", { confirm: true, reason: "erreur de saisie", revision: p.revision }, "Secrétaire");
  assert.deepEqual(p.signatures, {});
  assert.equal(p.reopenings.length, 1);
  assert.equal(await code(() => reopenEdl(r.id, "entree", { confirm: true, reason: "encore une fois" }, "x")), "invalid_transition");
  // modifier un passage partiellement signé efface la signature
  p = await signEdl(r.id, "entree", { role: "locataire", name: "Alice Fictive", png: await png(), revision: p.revision }, "R");
  p = await saveEdl(r.id, "entree", { revision: p.revision, lines: { "salle.sols": { proprete: "mauvaise" } } }, "R");
  assert.deepEqual(p.signatures, {});
  const actions = (await readAudit()).map((e) => e.action);
  for (const a of ["edl_modification", "edl_signature", "edl_reouverture"]) assert.ok(actions.includes(a as never), a);
  const audit = JSON.stringify(await readAudit());
  assert.ok(!audit.includes("iVBOR"), "aucune image de signature dans le journal");
  assert.ok((await readAudit()).find((e) => e.action === "edl_reouverture")?.detail?.includes("erreur de saisie"));
});

test("sortie indépendante de l'entrée ; un état des lieux appartient à une réservation existante", async () => {
  const r = await newRes();
  assert.equal(await code(() => getEdl("RES-inconnue")), "not_found");
  assert.equal(await code(() => saveEdl("RES-inconnue", "entree", { revision: 0 }, "x")), "not_found");
  assert.equal(await code(() => saveEdl("../etc", "entree", { revision: 0 }, "x")), "not_found");
  assert.equal(await code(async () => signEdl(r.id, "sortie", { role: "commune", name: "Al", png: await png(), revision: 0 }, "x")), "invalid_transition", "pas de signature sans enregistrement");
  await saveEdl(r.id, "sortie", { revision: 0, lines: { "cuisine.four": { proprete: "mauvaise", observations: "gras" } } }, "x");
  const e = await getEdl(r.id);
  assert.equal(e.entree, undefined);
  assert.equal(e.sortie?.lines["cuisine.four"]?.observations, "gras");
});

test("photos : WebP stocké 0600 hors public, plafond, suppression, appartenance au passage", async () => {
  const r = await newRes();
  const r2 = await createReservation({ ...base, startDate: "2031-07-01", endDate: "2031-07-01", status: "confirmee" }, "test");
  assert.equal(await code(async () => addPhoto(r.id, "entree", await jpeg(), "", "x")), "invalid_transition", "passage à enregistrer d'abord");
  await saveEdl(r.id, "entree", { revision: 0 }, "x");
  await saveEdl(r2.id, "entree", { revision: 0 }, "x");
  let p = await addPhoto(r.id, "entree", await jpeg(), "  Mur  fissuré ", "Richard");
  const ph = p.photos[0];
  assert.equal(ph.legend, "Mur fissuré");
  const file = path.join(dir, "salle-des-fetes", "edl-photos", `${ph.id}.webp`);
  assert.equal((await fs.stat(file)).mode & 0o777, 0o600);
  const data = await readPhoto(r.id, "entree", ph.id);
  assert.equal((await sharp(data).metadata()).format, "webp");
  assert.equal(await code(() => readPhoto(r2.id, "entree", ph.id)), "not_found", "autre réservation");
  assert.equal(await code(() => readPhoto(r.id, "sortie", ph.id)), "not_found", "autre passage");
  assert.equal(await code(() => readPhoto(r.id, "entree", "../../reservations")), "not_found");
  assert.equal(await code(() => addPhoto(r.id, "entree", Buffer.from("pas une image"), "", "x")), "unsupported_media");
  assert.equal(await code(() => addPhoto(r.id, "entree", Buffer.alloc(0), "", "x")), "validation_failed");
  for (let i = 1; i < EDL_LIMITS.photos; i++) p = await addPhoto(r.id, "entree", await jpeg(), "", "x");
  assert.equal(p.photos.length, EDL_LIMITS.photos);
  assert.equal(await code(async () => addPhoto(r.id, "entree", await jpeg(), "", "x")), "validation_failed");
  assert.equal((await fs.readdir(path.join(dir, "salle-des-fetes", "edl-photos"))).length, EDL_LIMITS.photos, "pas de fichier orphelin au refus");
  p = await deletePhoto(r.id, "entree", ph.id, "Richard");
  assert.equal(p.photos.length, EDL_LIMITS.photos - 1);
  await assert.rejects(fs.stat(file));
  assert.equal(await code(() => deletePhoto(r.id, "entree", ph.id, "x")), "not_found");
  const acts = (await readAudit()).map((e) => e.action);
  assert.ok(acts.includes("edl_photo_ajout") && acts.includes("edl_photo_suppression"));
});

test("compatibilité : l'état des lieux ne touche pas reservations.json ni la liste", async () => {
  const r = await newRes();
  const before = await fs.readFile(reservationsFile(), "utf8");
  await saveEdl(r.id, "entree", { revision: 0, lines: { "salle.sols": { proprete: "bonne" } } }, "x");
  assert.equal(await fs.readFile(reservationsFile(), "utf8"), before);
  assert.equal((await listReservations({ month: "2031-05" }, true)).length, 1);
  // une réservation sans état des lieux continue de fonctionner
  const r2 = await createReservation({ ...base, startDate: "2031-06-10", endDate: "2031-06-10", status: "confirmee" }, "t");
  assert.deepEqual(progress(await getEdl(r2.id)), { entree: "absent", sortie: "absent" });
});
