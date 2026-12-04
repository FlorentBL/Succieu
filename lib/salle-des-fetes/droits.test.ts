import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { AppError } from "../content/errors";
import { checkModule } from "../hub/access";
import { mostFrequentRights } from "../hub/group-rights";
import { ACCESS_LEVELS, levelsFor, noRights, type AccessLevel, type Rights } from "../hub/modules";
import { effectiveRights, hasAccess, parseRights, type HubUser } from "../hub/users";
import { ROUTE_LEVEL, type SalleRoute } from "./access";
import { createReservation, getDashboard, getReservation, listReservations, cancelReservation } from "./store";

let dir: string;
before(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "succieu-sdf-droits-"));
  process.env.DATA_DIR = dir;
});
after(() => fs.rm(dir, { recursive: true, force: true }));
beforeEach(() => fs.rm(path.join(dir, "salle-des-fetes"), { recursive: true, force: true }));

const user = (level: AccessLevel, extra: Partial<Rights> = {}) =>
  ({ id: "u", role: "membre", rights: { ...noRights(), "salle-des-fetes": level, ...extra } }) as unknown as HubUser;

const code = (fn: () => unknown): string => {
  try {
    fn();
    return "ok";
  } catch (e) {
    if (e instanceof AppError) return e.code;
    throw e;
  }
};

/** Verdict attendu par niveau et par route : none < read < detail < write. */
const RANK: Record<AccessLevel, number> = { none: 0, read: 1, detail: 2, write: 3 };

test("chaque route du module exige son niveau : refus 403 en dessous, accès au-dessus", () => {
  const routes = Object.keys(ROUTE_LEVEL) as SalleRoute[];
  assert.equal(routes.length, 18);
  for (const route of routes) {
    for (const lv of ACCESS_LEVELS) {
      const expected = RANK[lv] >= RANK[ROUTE_LEVEL[route]] ? "ok" : "forbidden";
      assert.equal(code(() => checkModule(user(lv), "salle-des-fetes", ROUTE_LEVEL[route])), expected, `${route} avec ${lv}`);
    }
  }
});

test("niveaux exacts par route (occupation = liste seule ; detail = lecture ; écritures = write)", () => {
  assert.deepEqual(
    { ...ROUTE_LEVEL },
    {
      list: "read", get: "detail", audit: "detail", dashboard: "detail", "export.csv": "detail", "export.ics": "detail",
      create: "write", update: "write", cancel: "write", status: "write", restore: "write",
      "edl.get": "detail", "edl.photo.get": "detail",
      "edl.save": "write", "edl.sign": "write", "edl.reopen": "write", "edl.photo.add": "write", "edl.photo.delete": "write",
    },
  );
  const detail = user("detail");
  for (const w of ["create", "update", "cancel", "status", "restore", "edl.save", "edl.sign", "edl.reopen", "edl.photo.add", "edl.photo.delete"] as const) {
    assert.equal(code(() => checkModule(detail, "salle-des-fetes", ROUTE_LEVEL[w])), "forbidden", w);
  }
  assert.equal(code(() => checkModule(user("none"), "salle-des-fetes", "read")), "forbidden");
});

test("un compte sans droit sur le module, ou admin : inchangé", () => {
  assert.equal(code(() => checkModule(user("none"), "salle-des-fetes", "read")), "forbidden");
  const admin = { id: "a", role: "admin", rights: {} } as unknown as HubUser;
  assert.equal(code(() => checkModule(admin, "salle-des-fetes", "write")), "ok");
});

const base = { startDate: "2031-05-10", endDate: "2031-05-11", roomTypes: ["grande"], name: "Alice Fictive", phone: "0600000000", email: "alice@example.org", address: "1 rue X", postalCity: "07300 Succieu", purpose: "Repas de classe", depositPaid: "non", balancePaid: "non", balanceAtKeys: "oui", keyHandover: "veille" };

async function seed() {
  const a = await createReservation({ ...base, status: "confirmee" }, "test");
  const b = await createReservation({ ...base, startDate: "2031-05-20", endDate: "2031-05-20", purpose: "Réunion annulée", name: "Bob Fictif", status: "demande" }, "test");
  await cancelReservation(b.id, "test");
  return { a, b };
}

test("Occupation (read) : seulement id, objet, dates, salles ; ni statut ni coordonnées", async () => {
  const { a } = await seed();
  const list = await listReservations({ month: "2031-05" }, false);
  assert.equal(list.length, 1);
  assert.deepEqual(Object.keys(list[0]).sort(), ["endDate", "id", "purpose", "roomTypes", "startDate"]);
  assert.equal(list[0].id, a.id);
  const text = JSON.stringify(list);
  for (const leak of ["Alice", "0600000000", "example.org", "confirmee", "Succieu"]) assert.ok(!text.includes(leak), leak);
});

test("Occupation : la recherche ne porte que sur l'objet, et le filtre de statut est ignoré", async () => {
  await seed();
  assert.equal((await listReservations({ month: "2031-05", q: "alice" }, false)).length, 0, "nom");
  assert.equal((await listReservations({ month: "2031-05", q: "0600" }, false)).length, 0, "téléphone");
  assert.equal((await listReservations({ month: "2031-05", q: "example.org" }, false)).length, 0, "mail");
  assert.equal((await listReservations({ month: "2031-05", q: "repas" }, false)).length, 1, "objet");
  // la corbeille n'est pas atteignable par un filtre de statut
  assert.equal((await listReservations({ month: "2031-05", status: "annulee" }, false)).length, 1);
  assert.equal((await listReservations({ month: "2031-05", status: "all" }, false)).length, 1);
  // …alors que le niveau détail la voit
  assert.equal((await listReservations({ month: "2031-05", status: "all" }, true)).length, 2);
});

test("Détail et Écriture (full) : liste complète, recherche sur nom/téléphone, détail et tableau de bord", async () => {
  const { a } = await seed();
  const list = (await listReservations({ month: "2031-05", q: "alice" }, true)) as unknown as { name: string; status: string }[];
  assert.equal(list.length, 1);
  assert.equal(list[0].name, "Alice Fictive");
  assert.equal(list[0].status, "confirmee");
  const one = (await getReservation(a.id, true)) as unknown as { phone: string; email: string };
  assert.equal(one.phone, "0600000000");
  assert.equal(one.email, "alice@example.org");
  const dash = await getDashboard(true);
  assert.ok(dash.counts.upcoming >= 1);
});

test("hasAccess : ordre none < read < detail < write", () => {
  const m = "salle-des-fetes" as const;
  assert.equal(hasAccess(user("read"), m, "read"), true);
  assert.equal(hasAccess(user("read"), m, "detail"), false);
  assert.equal(hasAccess(user("detail"), m, "read"), true);
  assert.equal(hasAccess(user("detail"), m, "detail"), true);
  assert.equal(hasAccess(user("detail"), m, "write"), false);
  assert.equal(hasAccess(user("write"), m, "detail"), true);
  assert.equal(hasAccess(user("write"), m, "write"), true);
  assert.equal(hasAccess(user("none"), m, "read"), false);
});

test("validation : « detail » accepté pour la salle des fêtes seulement", () => {
  assert.equal(parseRights({ "salle-des-fetes": "detail" })["salle-des-fetes"], "detail");
  for (const mod of ["documents", "actus-agenda", "espace-bureau"]) {
    assert.throws(() => parseRights({ [mod]: "detail" }), (e) => e instanceof AppError && e.code === "validation_failed", mod);
  }
  assert.deepEqual(levelsFor("documents"), ["none", "read", "write"]);
  assert.deepEqual(levelsFor("salle-des-fetes"), ["none", "read", "detail", "write"]);
});

test("anciens fichiers (none/read/write) toujours valides et lus à l'identique", () => {
  const legacy = { documents: "read", "salle-des-fetes": "write", "actus-agenda": "none" };
  assert.deepEqual(parseRights(legacy), { ...noRights(), ...legacy });
  const eff = effectiveRights({ role: "membre", rights: legacy as Partial<Rights> as Rights });
  assert.equal(eff["salle-des-fetes"], "write");
  assert.equal(eff.documents, "read");
  assert.equal(eff["espace-bureau"], "none");
});

test("un « detail » posé à la main sur un autre module ne donne jamais plus que la lecture", () => {
  const u = { role: "membre", rights: { ...noRights(), documents: "detail" } } as unknown as HubUser;
  assert.equal(effectiveRights(u).documents, "read");
  assert.equal(hasAccess(u, "documents", "detail"), false);
  assert.equal(hasAccess(u, "documents", "write"), false);
});

test("modèles de groupe : « detail » jamais proposé hors salle des fêtes", () => {
  const members = ["a", "b", "c"].map((id) => ({
    id, identifier: id, displayName: id, role: "membre", category: "bureau" as const,
    rights: { documents: "detail", "salle-des-fetes": "detail" } as unknown as Partial<Rights>,
  }));
  const r = mostFrequentRights(members, "bureau");
  assert.equal(r["salle-des-fetes"], "detail");
  assert.notEqual(r.documents, "detail");
});

test("état des lieux : Occupation (read) refusé partout, Détail lit seulement, Écriture écrit", () => {
  const edl = (Object.keys(ROUTE_LEVEL) as SalleRoute[]).filter((r) => r.startsWith("edl."));
  assert.equal(edl.length, 7);
  for (const r of edl) {
    assert.equal(code(() => checkModule(user("read"), "salle-des-fetes", ROUTE_LEVEL[r])), "forbidden", `read ${r}`);
    assert.equal(code(() => checkModule(user("none"), "salle-des-fetes", ROUTE_LEVEL[r])), "forbidden", `none ${r}`);
    assert.equal(code(() => checkModule(user("write"), "salle-des-fetes", ROUTE_LEVEL[r])), "ok", `write ${r}`);
    const reads = r === "edl.get" || r === "edl.photo.get";
    assert.equal(code(() => checkModule(user("detail"), "salle-des-fetes", ROUTE_LEVEL[r])), reads ? "ok" : "forbidden", `detail ${r}`);
  }
});

test("aucune donnée d'état des lieux dans les projections de réservation (Occupation, détail, liste)", async () => {
  const { a } = await seed();
  const { saveEdl } = await import("./edl-store");
  await saveEdl(a.id, "entree", { revision: 0, lines: { "salle.sols": { proprete: "mauvaise", observations: "SECRET-EDL" } } }, "t");
  for (const full of [false, true]) {
    const text = JSON.stringify(await listReservations({ month: "2031-05" }, full)) + JSON.stringify(await getReservation(a.id, full)) + JSON.stringify(await getDashboard(full));
    assert.ok(!text.includes("SECRET-EDL"));
    assert.ok(!/edl|entree|signatures/i.test(text.replace(/keyHandovers/g, "")), "pas de champ edl");
  }
});
