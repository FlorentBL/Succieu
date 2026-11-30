#!/usr/bin/env node
// Droits du module salle-des-fetes (Occupation / Détail / Écriture) : routes HTTP ET interface navigateur
// (Playwright headless, contexte isolé). Serveur `next start` éphémère, DATA_DIR temporaire, comptes et
// réservations FICTIFS ; jamais de donnée de production ni de profil Chrome réel.
// Prérequis : `next build` fait ; PLAYWRIGHT_CORE = chemin d'un paquet playwright-core installé.
// Usage : PLAYWRIGHT_CORE=/chemin/node_modules/playwright-core node scripts/e2e-salle-droits.mjs
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? "/tmp/pw/node_modules/playwright-core");

const PORT = process.env.E2E_PORT ?? "3461";
const BASE = `http://127.0.0.1:${PORT}`;
const SHOTS = process.env.SHOTS_DIR ?? "/tmp/sdfshots";
const ADMIN_PW = "admin-e2e-fictif-123";
const dataDir = mkdtempSync(path.join(os.tmpdir(), "succieu-e2e-sdf-"));
mkdirSync(SHOTS, { recursive: true });
execFileSync("node", ["scripts/hub-create-admin.mjs", "admin", "Admin Fictif"], { input: ADMIN_PW, env: { ...process.env, DATA_DIR: dataDir } });

const server = spawn("npx", ["next", "start", "-p", PORT, "-H", "127.0.0.1"], {
  env: { ...process.env, NODE_ENV: "production", DATA_DIR: dataDir, DRIVE_URL: "", DRIVE_ADMIN_USER: "", DRIVE_ADMIN_PASSWORD: "", SESSION_SECRET: "e2e-session-secret-fictif-0123456789abcdef", REVIEW_API_TOKEN: "e2e-review-token-fictif-0123456789", SITE_ORIGINS: BASE },
  stdio: "ignore",
  detached: true,
});
const stop = () => {
  try { process.kill(-server.pid, "SIGTERM"); } catch {}
  rmSync(dataDir, { recursive: true, force: true });
};
process.on("exit", stop);

async function req(method, url, { body, cookie } = {}) {
  const r = await fetch(BASE + url, {
    method,
    redirect: "manual",
    headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(method !== "GET" ? { Origin: BASE } : {}), ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  const sc = r.headers.get("set-cookie");
  return { status: r.status, json, text, cookie: sc ? sc.split(";")[0] : null };
}

let failed = 0;
const step = async (name, fn) => {
  try { await fn(); console.log(`ok   ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.message}`); }
};

const LEVELS = ["none", "read", "detail", "write"];
const NAME = { none: "Alba Aucun", read: "Bruno Occupation", detail: "Carla Detail", write: "Denis Ecriture" };
const RESA = { startDate: "2031-05-10", endDate: "2031-05-11", roomTypes: ["grande"], name: "Alice Fictive", phone: "0600000000", email: "alice@example.org", address: "1 rue Fictive", postalCity: "07300 Succieu", purpose: "Repas de classe", status: "confirmee", depositPaid: "non", balancePaid: "non", balanceAtKeys: "oui", keyHandover: "veille" };
const PHONE = "0600000000";

let browser;
try {
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(`${BASE}/api/hub/session`)).status === 401) break; } catch {}
    await new Promise((r) => setTimeout(r, 500));
    if (i === 79) throw new Error("serveur indisponible (build fait ?)");
  }
  const admin = (await req("POST", "/api/hub/login", { body: { identifier: "admin", password: ADMIN_PW } })).cookie;
  const cookies = {};
  for (const lv of LEVELS) {
    const c = await req("POST", "/api/admin/users", { cookie: admin, body: { displayName: NAME[lv], rights: { "salle-des-fetes": lv } } });
    assert.equal(c.status, 201, JSON.stringify(c.json));
    const l = await req("POST", "/api/hub/login", { body: { identifier: c.json.user.identifier, password: c.json.password } });
    assert.equal(l.status, 200);
    cookies[lv] = l.cookie;
  }
  cookies.admin = admin;
  const created = await req("POST", "/api/salle-des-fetes/reservations", { cookie: admin, body: RESA });
  assert.equal(created.status, 201, created.text);
  const id = created.json.reservation.id;
  const gone = await req("POST", "/api/salle-des-fetes/reservations", { cookie: admin, body: { ...RESA, startDate: "2031-05-20", endDate: "2031-05-20", purpose: "Annulée", name: "Bob Fictif" } });
  await req("DELETE", `/api/salle-des-fetes/reservations/${gone.json.reservation.id}`, { cookie: admin });

  await step("droit « detail » refusé hors salle des fêtes (validation admin)", async () => {
    const u = (await req("GET", "/api/admin/users", { cookie: admin })).json.users.find((x) => x.displayName === NAME.none);
    for (const m of ["documents", "actus-agenda", "espace-bureau"]) {
      const r = await req("PATCH", `/api/admin/users/${u.id}`, { cookie: admin, body: { rights: { [m]: "detail" } } });
      assert.equal(r.status, 422, m);
    }
    assert.equal((await req("PATCH", `/api/admin/users/${u.id}`, { cookie: admin, body: { rights: { "salle-des-fetes": "detail" } } })).status, 200);
    assert.equal((await req("PATCH", `/api/admin/users/${u.id}`, { cookie: admin, body: { rights: { "salle-des-fetes": "none" } } })).status, 200);
  });

  // Tableau route × niveau : 200/201 (autorisé) ou 403 ; aucune écriture n'est tentée avec un compte « detail ».
  const reads = [
    ["list", "GET", "/api/salle-des-fetes/reservations?month=2031-05", { none: 403, read: 200, detail: 200, write: 200 }],
    ["get", "GET", `/api/salle-des-fetes/reservations/${id}`, { none: 403, read: 403, detail: 200, write: 200 }],
    ["audit", "GET", `/api/salle-des-fetes/audit?reservationId=${id}`, { none: 403, read: 403, detail: 200, write: 200 }],
    ["dashboard", "GET", "/api/salle-des-fetes/dashboard", { none: 403, read: 403, detail: 200, write: 200 }],
    ["export.csv", "GET", "/api/salle-des-fetes/reservations/export.csv?month=2031-05", { none: 403, read: 403, detail: 200, write: 200 }],
    ["export.ics", "GET", "/api/salle-des-fetes/reservations/export.ics?month=2031-05", { none: 403, read: 403, detail: 200, write: 200 }],
  ];
  await step("lectures : refus serveur par niveau", async () => {
    for (const [name, m, url, expected] of reads) for (const lv of LEVELS) assert.equal((await req(m, url, { cookie: cookies[lv] })).status, expected[lv], `${name} / ${lv}`);
  });
  await step("écritures : refusées sauf niveau write (et rien n'est modifié)", async () => {
    for (const lv of ["none", "read", "detail"]) {
      const c = cookies[lv];
      assert.equal((await req("POST", "/api/salle-des-fetes/reservations", { cookie: c, body: { ...RESA, startDate: "2031-06-01", endDate: "2031-06-01" } })).status, 403, `POST ${lv}`);
      assert.equal((await req("PUT", `/api/salle-des-fetes/reservations/${id}`, { cookie: c, body: { ...RESA, purpose: "Piraté" } })).status, 403, `PUT ${lv}`);
      assert.equal((await req("DELETE", `/api/salle-des-fetes/reservations/${id}`, { cookie: c })).status, 403, `DELETE ${lv}`);
      assert.equal((await req("PATCH", `/api/salle-des-fetes/reservations/${id}/status`, { cookie: c, body: { status: "annulee" } })).status, 403, `status ${lv}`);
      assert.equal((await req("POST", `/api/salle-des-fetes/reservations/${id}/restore`, { cookie: c, body: {} })).status, 403, `restore ${lv}`);
    }
    const one = (await req("GET", `/api/salle-des-fetes/reservations/${id}`, { cookie: admin })).json.reservation;
    assert.equal(one.purpose, "Repas de classe");
    assert.equal(one.status, "confirmee");
  });
  await step("projection Occupation : id, objet, dates, salles uniquement ; recherche sur l'objet seulement", async () => {
    const list = (await req("GET", "/api/salle-des-fetes/reservations?month=2031-05&status=all", { cookie: cookies.read })).json.reservations;
    assert.equal(list.length, 1, "la corbeille n'est pas atteignable");
    assert.deepEqual(Object.keys(list[0]).sort(), ["endDate", "id", "purpose", "roomTypes", "startDate"]);
    for (const q of ["Alice", "0600", "example.org"]) assert.equal((await req("GET", `/api/salle-des-fetes/reservations?month=2031-05&q=${q}`, { cookie: cookies.read })).json.reservations.length, 0, q);
    assert.equal((await req("GET", "/api/salle-des-fetes/reservations?month=2031-05&q=repas", { cookie: cookies.read })).json.reservations.length, 1);
    const full = (await req("GET", "/api/salle-des-fetes/reservations?month=2031-05&q=alice", { cookie: cookies.detail })).json.reservations;
    assert.equal(full.length, 1);
    assert.equal(full[0].phone, PHONE);
  });

  // ───────── Interface navigateur (contexte isolé) ─────────
  const sessionCookies = (c) => c.split("; ").map((kv) => { const [name, ...v] = kv.split("="); return { name, value: v.join("="), url: BASE }; });
  browser = await chromium.launch({ headless: true });
  const openPage = async (lv, viewport) => {
    const ctx = await browser.newContext({ viewport, locale: "fr-FR" });
    await ctx.addCookies(sessionCookies(cookies[lv]));
    const page = await ctx.newPage();
    await page.goto(`${BASE}/espace-bureau/salle-des-fetes`);
    // Aller au mois de la réservation (mai 2031) depuis le mois courant.
    await page.getByRole("heading", { level: 1 }).first().waitFor();
    for (let i = 0; i < 80; i++) {
      const t = (await page.locator("h2.font-display").filter({ hasText: /\d{4}/ }).first().textContent()) ?? "";
      if (/mai 2031/i.test(t)) break;
      await page.getByRole("button", { name: "Mois suivant" }).click();
      await page.waitForTimeout(40);
    }
    return { ctx, page };
  };
  const writeButtons = /^(Ajouter une réservation|Modifier|Enregistrer|Annuler la réservation|Restaurer)/;

  for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    const tag = viewport.width;
    await step(`Occupation (${tag}) : planning sans détail, entrées non cliquables`, async () => {
      const { ctx, page } = await openPage("read", viewport);
      try {
        const entry = page.locator("strong:visible", { hasText: "Repas de classe" }).first();
        await entry.waitFor();
        const body = await page.locator("main").innerText();
        for (const leak of ["Alice", PHONE, "example.org", "Confirmée", "Statut", "Exporter CSV"]) assert.ok(!body.includes(leak), `fuite : ${leak}`);
        assert.equal(await page.getByRole("button", { name: /Repas de classe/ }).count(), 0, "entrée cliquable");
        assert.equal(await page.getByRole("button", { name: writeButtons }).count(), 0);
        await entry.click();
        assert.equal(await page.locator("dialog[open]").count(), 0, "un dialogue s'est ouvert");
        await page.screenshot({ path: `${SHOTS}/occupation-${tag}.png` });
      } finally { await ctx.close(); }
    });
    await step(`Détail (${tag}) : coordonnées visibles, aucun bouton d'écriture`, async () => {
      const { ctx, page } = await openPage("detail", viewport);
      try {
        await page.getByRole("button", { name: /Repas de classe/ }).first().waitFor();
        assert.equal(await page.getByRole("button", { name: writeButtons }).count(), 0, "bouton d'écriture visible");
        assert.equal(await page.getByRole("button", { name: /Ajouter/ }).count(), 0);
        await page.getByRole("button", { name: /Repas de classe/ }).first().click();
        const dlg = page.locator("dialog[open]");
        await dlg.waitFor();
        const text = await dlg.innerText();
        for (const want of ["Alice Fictive", PHONE, "alice@example.org", "Confirmée", "Historique des modifications"]) assert.ok(text.includes(want), `manque : ${want}`);
        assert.equal(await dlg.locator("input, select, textarea, button[type=submit]").count(), 0, "champ de saisie dans le détail");
        assert.equal(await dlg.getByRole("button", { name: writeButtons }).count(), 0);
        await page.screenshot({ path: `${SHOTS}/detail-${tag}.png` });
      } finally { await ctx.close(); }
    });
    await step(`Écriture (${tag}) : inchangé (ajout et formulaire d'édition)`, async () => {
      const { ctx, page } = await openPage("write", viewport);
      try {
        await page.getByRole("button", { name: /Ajouter une réservation/ }).waitFor();
        await page.getByRole("button", { name: /Repas de classe/ }).first().click();
        const dlg = page.locator("dialog[open]");
        await dlg.waitFor();
        await dlg.getByRole("button", { name: /Enregistrer les modifications/ }).waitFor();
        assert.ok(await dlg.locator("input").count() > 3);
        await page.screenshot({ path: `${SHOTS}/ecriture-${tag}.png` });
      } finally { await ctx.close(); }
    });
  }
  await step("compte « none » : module invisible, page renvoyée à l'accueil du hub", async () => {
    const r = await req("GET", "/espace-bureau/salle-des-fetes", { cookie: cookies.none });
    assert.ok([307, 308].includes(r.status), `statut ${r.status}`);
  });
} catch (e) {
  failed++;
  console.log(`FAIL ${e.stack ?? e.message}`);
} finally {
  await browser?.close();
  stop();
}
console.log(failed ? `\n${failed} échec(s)` : "\nTous les contrôles passent.");
process.exit(failed ? 1 : 0);
