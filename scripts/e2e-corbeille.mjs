#!/usr/bin/env node
// Corbeille des dossiers de l'Espace Bureau : routes HTTP et interface navigateur (Playwright headless, contexte isolé).
// Serveur `next start` éphémère, DATA_DIR temporaire, comptes et dossiers FICTIFS ; jamais de donnée de production.
// Prérequis : `next build` fait ; PLAYWRIGHT_CORE = chemin d'un paquet playwright-core installé.
// Usage : PLAYWRIGHT_CORE=/chemin/node_modules/playwright-core node scripts/e2e-corbeille.mjs
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? "/tmp/pw/node_modules/playwright-core");

const PORT = process.env.E2E_PORT ?? "3462";
const BASE = `http://127.0.0.1:${PORT}`;
const SHOTS = process.env.SHOTS_DIR ?? "/tmp/corbeille-shots";
const ADMIN_PW = "admin-e2e-fictif-123";
const dataDir = mkdtempSync(path.join(os.tmpdir(), "succieu-e2e-corbeille-"));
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

let browser;
try {
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(`${BASE}/api/hub/session`)).status === 401) break; } catch {}
    await new Promise((r) => setTimeout(r, 500));
    if (i === 79) throw new Error("serveur indisponible (build fait ?)");
  }
  const admin = (await req("POST", "/api/hub/login", { body: { identifier: "admin", password: ADMIN_PW } })).cookie;
  const compte = async (displayName, level) => {
    const c = await req("POST", "/api/admin/users", { cookie: admin, body: { displayName, rights: { "espace-bureau": level } } });
    assert.equal(c.status, 201, JSON.stringify(c.json));
    const l = await req("POST", "/api/hub/login", { body: { identifier: c.json.user.identifier, password: c.json.password } });
    assert.equal(l.status, 200);
    return l.cookie;
  };
  const membre = await compte("Denis Ecriture", "write");
  const lecteur = await compte("Bruno Lecture", "read");
  const dossier = async (titre) => {
    const r = await req("POST", "/api/espace-bureau/dossiers", { cookie: admin, body: { titre, priorite: "P1", aVoirEnBureau: true } });
    assert.equal(r.status, 201, r.text);
    return r.json.id ?? r.json.dossier?.id;
  };
  const idErreur = await dossier("Dossier créé par erreur");
  const idGarde = await dossier("Dossier à conserver");
  const idRestaure = await dossier("Dossier à restaurer");

  await step("API : supprimer = write seulement (lecteur 403), origine exigée", async () => {
    assert.equal((await req("POST", `/api/espace-bureau/dossiers/${idErreur}/supprimer`, { cookie: lecteur, body: {} })).status, 403);
    const sansOrigine = await fetch(`${BASE}/api/espace-bureau/dossiers/${idErreur}/supprimer`, { method: "POST", headers: { Cookie: membre, "Content-Type": "application/json", Origin: "https://autre.example" }, body: "{}" });
    assert.ok([400, 403].includes(sansOrigine.status), String(sansOrigine.status));
  });
  await step("API : suppression par un membre, dossier absent partout et 404, écritures refusées", async () => {
    assert.equal((await req("POST", `/api/espace-bureau/dossiers/${idErreur}/supprimer`, { cookie: membre, body: {} })).status, 200);
    const liste = await req("GET", "/api/espace-bureau/dossiers?statut=tous", { cookie: membre });
    assert.ok(!liste.text.includes("créé par erreur"));
    assert.equal((await req("GET", `/api/espace-bureau/dossiers/${idErreur}`, { cookie: membre })).status, 404);
    assert.equal((await req("GET", `/api/espace-bureau/dossiers/${idErreur}`, { cookie: admin })).status, 404);
    for (const [m, u, b] of [["PATCH", "", { titre: "x" }], ["POST", "/nouvelles", { texte: "x" }], ["POST", "/clore", {}], ["POST", "/rouvrir", {}], ["POST", "/bureau", { valeur: true }], ["POST", "/supprimer", {}]]) {
      assert.equal((await req(m, `/api/espace-bureau/dossiers/${idErreur}${u}`, { cookie: membre, body: b })).status, 404, `${m} ${u}`);
    }
    const x = await fetch(`${BASE}/api/espace-bureau/export`, { headers: { Cookie: membre } });
    assert.ok(!Buffer.from(await x.arrayBuffer()).toString("latin1").includes("créé par erreur"));
  });
  await step("API : corbeille et restauration réservées aux administrateurs", async () => {
    for (const c of [membre, lecteur]) {
      assert.equal((await req("GET", "/api/espace-bureau/corbeille", { cookie: c })).status, 403);
      assert.equal((await req("POST", `/api/espace-bureau/dossiers/${idErreur}/restaurer`, { cookie: c, body: {} })).status, 403);
    }
    const t = await req("GET", "/api/espace-bureau/corbeille", { cookie: admin });
    assert.equal(t.status, 200);
    assert.equal(t.json.length, 1);
    assert.equal(t.json[0].supprimePar, "Denis Ecriture");
  });

  // ───────── Interface navigateur (contexte isolé) ─────────
  const sessionCookies = (c) => c.split("; ").map((kv) => { const [name, ...v] = kv.split("="); return { name, value: v.join("="), url: BASE }; });
  browser = await chromium.launch({ headless: true });
  const ouvrir = async (cookie, viewport, url) => {
    const ctx = await browser.newContext({ viewport, locale: "fr-FR" });
    await ctx.addCookies(sessionCookies(cookie));
    const page = await ctx.newPage();
    await page.goto(`${BASE}${url}`);
    return { ctx, page };
  };
  for (const [nom, viewport] of [["1280", { width: 1280, height: 800 }], ["390", { width: 390, height: 844 }]]) {
    await step(`navigateur ${nom} : un membre supprime un dossier, il disparaît ; pas de corbeille pour lui`, async () => {
      const { ctx, page } = await ouvrir(membre, viewport, `/espace-bureau/bureau/dossier/${idGarde}`);
      await page.getByRole("heading", { level: 2, name: "Dossier à conserver" }).waitFor();
      assert.equal(await page.getByRole("link", { name: "Corbeille" }).count(), 0);
      await page.getByRole("button", { name: "Supprimer ce dossier" }).click();
      const txt = await page.getByRole("alertdialog").innerText();
      assert.ok(txt.includes("« Dossier à conserver »") && txt.includes("Seul un administrateur pourra le restaurer"), txt);
      await page.screenshot({ path: `${SHOTS}/confirmation-${nom}.png` });
      await page.getByRole("button", { name: "Oui, supprimer ce dossier" }).click();
      await page.waitForURL(`${BASE}/espace-bureau/bureau`);
      await page.goto(`${BASE}/espace-bureau/bureau/tous`);
      await page.getByText("Dossier à restaurer").first().waitFor();
      assert.equal(await page.getByText("Dossier à conserver").count(), 0);
      await page.goto(`${BASE}/espace-bureau/bureau/corbeille`);
      await page.waitForURL(`${BASE}/espace-bureau/bureau`);
      await ctx.close();
      // remise en état pour le viewport suivant : l'administrateur restaure
      assert.equal((await req("POST", `/api/espace-bureau/dossiers/${idGarde}/restaurer`, { cookie: admin, body: {} })).status, 200);
    });
    await step(`navigateur ${nom} : l'administrateur voit la corbeille et restaure`, async () => {
      assert.equal((await req("POST", `/api/espace-bureau/dossiers/${idRestaure}/supprimer`, { cookie: membre, body: {} })).status, 200);
      const { ctx, page } = await ouvrir(admin, viewport, "/espace-bureau/bureau/corbeille");
      await page.getByRole("heading", { level: 2, name: "Corbeille" }).waitFor();
      const ligne = page.getByRole("listitem").filter({ hasText: "Dossier à restaurer" });
      await ligne.waitFor();
      assert.ok((await ligne.innerText()).includes("Denis Ecriture"));
      await page.screenshot({ path: `${SHOTS}/corbeille-${nom}.png` });
      await ligne.getByRole("button", { name: /Restaurer/ }).click();
      await ligne.waitFor({ state: "detached" });
      await page.goto(`${BASE}/espace-bureau/bureau/tous`);
      await page.getByText("Dossier à restaurer").first().waitFor();
      await ctx.close();
    });
  }
} catch (e) {
  failed++;
  console.log(`ERREUR ${e.stack}`);
} finally {
  await browser?.close();
  stop();
}
console.log(failed ? `${failed} échec(s)` : "tout est ok");
process.exit(failed ? 1 : 0);
