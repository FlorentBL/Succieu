#!/usr/bin/env node
// État des lieux de la salle des fêtes en vrai navigateur : saisie d'entrée, enregistrement automatique, photo,
// signatures tracées, verrouillage, écarts de sortie, réouverture, droits (detail / read) et impression A4 (PDF).
// Serveur `next start` éphémère, DATA_DIR temporaire, comptes et réservation FICTIFS ; Playwright headless en contexte
// isolé ; jamais de donnée de production ni de profil Chrome réel.
// Prérequis : `next build` fait ; PLAYWRIGHT_CORE = chemin d'un paquet playwright-core installé hors du dépôt.
// Usage : PLAYWRIGHT_CORE=/tmp/pw10/node_modules/playwright-core node scripts/e2e-etat-des-lieux.mjs
// CHROMIUM_PATH : exécutable Chromium si la révision attendue par playwright-core n'est pas installée.
// Captures et PDF : SHOTS_DIR (défaut /tmp/edl-shots).
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? "/tmp/pw/node_modules/playwright-core");

const PORT = process.env.E2E_PORT ?? "3462";
const BASE = `http://127.0.0.1:${PORT}`;
const SHOTS = process.env.SHOTS_DIR ?? "/tmp/edl-shots";
const ADMIN_PW = "admin-e2e-fictif-123";
const dataDir = mkdtempSync(path.join(os.tmpdir(), "succieu-e2e-edl-"));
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

/** PNG fictif (dégradé) sans dépendance : IHDR + IDAT zlib + IEND. */
function fakePng(w = 640, h = 480) {
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]); const o = Buffer.alloc(4); o.writeUInt32BE(d.length); const c = Buffer.alloc(4); c.writeUInt32BE(crc(b)); return Buffer.concat([o, b, c]); };
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1); raw[o] = 0; raw[o + 1 + x * 3] = (x * 255) / w; raw[o + 2 + x * 3] = (y * 255) / h; raw[o + 3 + x * 3] = 120; }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const PHOTO = path.join(dataDir, "photo-fictive.png");
writeFileSync(PHOTO, fakePng());

const RESA = { startDate: "2031-05-10", endDate: "2031-05-11", roomTypes: ["grande"], name: "Alice Fictive", phone: "0600000000", email: "alice@example.org", address: "1 rue Fictive", postalCity: "07300 Succieu", purpose: "Repas de classe", status: "confirmee", depositPaid: "non", balancePaid: "non", balanceAtKeys: "oui", keyHandover: "veille" };
const VIEWPORTS = { phone: { width: 390, height: 844 }, tablet: { width: 820, height: 1180 }, desktop: { width: 1280, height: 800 } };
const pdfPages = (file) => (readFileSync(file).toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;

/** Une image par page du PDF (macOS : sips) pour les contrôler à l'œil ; sans effet ailleurs. */
async function pagesToPng(page, file, n) {
  for (let i = 1; i <= n; i++) {
    const one = file.replace(/\.pdf$/, `-p${i}.pdf`);
    await page.pdf({ path: one, format: "A4", preferCSSPageSize: true, printBackground: true, pageRanges: String(i) }).catch(() => {});
    try { execFileSync("sips", ["-s", "format", "png", "-Z", "1400", one, "--out", one.replace(/\.pdf$/, ".png")], { stdio: "ignore" }); } catch {}
    rmSync(one, { force: true });
  }
}

let browser;
try {
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(`${BASE}/api/hub/session`)).status === 401) break; } catch {}
    await new Promise((r) => setTimeout(r, 500));
    if (i === 79) throw new Error("serveur indisponible (build fait ?)");
  }
  const admin = (await req("POST", "/api/hub/login", { body: { identifier: "admin", password: ADMIN_PW } })).cookie;
  const cookies = {};
  for (const [lv, name] of [["read", "Bruno Occupation"], ["detail", "Carla Detail"], ["write", "Denis Ecriture"]]) {
    const c = await req("POST", "/api/admin/users", { cookie: admin, body: { displayName: name, rights: { "salle-des-fetes": lv } } });
    assert.equal(c.status, 201, JSON.stringify(c.json));
    const l = await req("POST", "/api/hub/login", { body: { identifier: c.json.user.identifier, password: c.json.password } });
    assert.equal(l.status, 200);
    cookies[lv] = l.cookie;
  }
  const created = await req("POST", "/api/salle-des-fetes/reservations", { cookie: cookies.write, body: RESA });
  assert.equal(created.status, 201, created.text);
  const id = created.json.reservation.id;
  const EDL = `/api/salle-des-fetes/reservations/${id}/edl`;
  const PRINT = `/espace-bureau/salle-des-fetes/etat-des-lieux/${id}`;

  const sessionCookies = (c) => c.split("; ").map((kv) => { const [name, ...v] = kv.split("="); return { name, value: v.join("="), url: BASE }; });
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined });
  const openPage = async (lv, viewport, touch = false) => {
    const ctx = await browser.newContext({ viewport, locale: "fr-FR", timezoneId: "Europe/Paris", hasTouch: touch, isMobile: touch });
    await ctx.addCookies(sessionCookies(cookies[lv]));
    const page = await ctx.newPage();
    page.on("dialog", (d) => d.accept());
    await page.goto(`${BASE}/espace-bureau/salle-des-fetes`);
    await page.getByRole("heading", { level: 1 }).first().waitFor();
    for (let i = 0; i < 80; i++) {
      const t = (await page.locator("h2.font-display").filter({ hasText: /\d{4}/ }).first().textContent()) ?? "";
      if (/mai 2031/i.test(t)) break;
      await page.getByRole("button", { name: "Mois suivant" }).click();
      await page.waitForTimeout(40);
    }
    return { ctx, page };
  };
  /** Ouvre la réservation puis l'écran « État des lieux » ; renvoie le dialogue de l'état des lieux. */
  const openEdl = async (page) => {
    await page.getByRole("button", { name: /Repas de classe/ }).first().click();
    await page.locator("dialog[open]").first().waitFor();
    await page.getByRole("button", { name: "État des lieux", exact: true }).click();
    const dlg = page.locator("dialog[open]").filter({ hasText: "ÉTAT DES LIEUX" }).last();
    await dlg.getByRole("button", { name: /^Entrée/ }).waitFor();
    return dlg;
  };
  const lineGroup = (dlg, label) => dlg.locator("div.grid").filter({ has: dlg.page().locator(`span:text-is("${label}")`) });
  /** Cibles tactiles interactives visibles de moins de 48 px de côté (checkbox 24 px exclues si enveloppées par un label ≥ 48). */
  const smallTargets = (dlg) => dlg.evaluate((root) => {
    const out = [];
    for (const el of root.querySelectorAll("button, a[href], input:not([type=file]), textarea, select, label")) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      if (el.tagName === "INPUT" && el.type === "checkbox" && el.closest("label")) continue;
      if (el.tagName === "LABEL" && !el.querySelector("input[type=file]")) continue;
      if (r.height < 47.5 || r.width < 47.5) out.push(`${el.tagName} « ${(el.innerText || el.getAttribute("aria-label") || "").slice(0, 40)} » ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    return out;
  });
  const noOverflow = async (page, what) => {
    const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    assert.ok(o.sw <= o.cw + 1, `${what} : débordement horizontal ${o.sw} > ${o.cw}`);
  };
  /** Trace un paraphe dans le canevas (souris, ou touches CDP si touch) ; renvoie le défilement de la page avant/après. */
  const sign = async (page, canvas, touch) => {
    await canvas.scrollIntoViewIfNeeded();
    const b = await canvas.boundingBox();
    const pts = [[0.15, 0.7], [0.25, 0.3], [0.35, 0.75], [0.5, 0.25], [0.65, 0.7], [0.8, 0.35]].map(([x, y]) => ({ x: b.x + b.width * x, y: b.y + b.height * y }));
    const before = await page.evaluate(() => [window.scrollY, document.querySelector("dialog[open]:last-of-type")?.scrollTop ?? 0]);
    if (touch) {
      const cdp = await page.context().newCDPSession(page);
      const ev = (type, p) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: p ? [{ x: p.x, y: p.y, id: 1 }] : [] });
      await ev("touchStart", pts[0]);
      for (const p of pts.slice(1)) { await ev("touchMove", p); await page.waitForTimeout(20); }
      await ev("touchEnd");
      await cdp.detach();
    } else {
      await page.mouse.move(pts[0].x, pts[0].y);
      await page.mouse.down();
      for (const p of pts.slice(1)) await page.mouse.move(p.x, p.y, { steps: 6 });
      await page.mouse.up();
    }
    const after = await page.evaluate(() => [window.scrollY, document.querySelector("dialog[open]:last-of-type")?.scrollTop ?? 0]);
    return { before, after };
  };

  // ───────── API : droits (read / detail) ─────────
  await step("droits API : read = 403 sur l'état des lieux ; detail = lecture seule", async () => {
    assert.equal((await req("GET", EDL, { cookie: cookies.read })).status, 403);
    assert.equal((await req("GET", EDL, { cookie: cookies.detail })).status, 200);
    assert.equal((await req("PUT", `${EDL}/entree`, { cookie: cookies.detail, body: { revision: 0, lines: {}, consignes: {} } })).status, 403);
    assert.equal((await req("POST", `${EDL}/entree/photos`, { cookie: cookies.detail })).status, 403);
  });
  await step("page imprimable : read renvoyé (404/redirection), detail et write 200", async () => {
    const r = await req("GET", PRINT, { cookie: cookies.read });
    assert.ok([307, 308, 403, 404].includes(r.status), `read : statut ${r.status}`);
    assert.ok(!r.text.includes("Alice Fictive"), "fuite du nom du locataire pour le compte read");
    assert.equal((await req("GET", PRINT, { cookie: cookies.detail })).status, 200);
    assert.equal((await req("GET", PRINT, { cookie: cookies.write })).status, 200);
  });

  // ───────── Entrée, tablette (souris) ─────────
  let signLayout;
  await step("ENTRÉE (tablette) : remplir, enregistrement automatique, persistance après rechargement", async () => {
    const { ctx, page } = await openPage("write", VIEWPORTS.tablet);
    try {
      const dlg = await openEdl(page);
      await page.screenshot({ path: `${SHOTS}/entree-vide-tablette.png` });
      const sols = lineGroup(dlg, "Sols").first();
      await sols.getByRole("button", { name: "Bonne", exact: true }).click();
      const murs = lineGroup(dlg, "Murs").first();
      await murs.getByRole("button", { name: "Mauvaise", exact: true }).click();
      await dlg.getByLabel("Observations et réserves — Salle, Murs").fill("Trace de choc près de la porte");
      await dlg.getByRole("checkbox").first().check();
      await dlg.getByText(/Enregistré à/).waitFor({ timeout: 9000 }); // enregistrement automatique (3 s)
      await page.screenshot({ path: `${SHOTS}/entree-rempli-tablette.png` });
      await page.reload();
    } finally { await ctx.close(); }
    const { ctx: c2, page: p2 } = await openPage("write", VIEWPORTS.tablet);
    try {
      const dlg = await openEdl(p2);
      assert.equal(await lineGroup(dlg, "Sols").first().getByRole("button", { name: "Bonne", exact: true }).getAttribute("aria-pressed"), "true");
      assert.equal(await lineGroup(dlg, "Murs").first().getByRole("button", { name: "Mauvaise", exact: true }).getAttribute("aria-pressed"), "true");
      assert.equal(await dlg.getByLabel("Observations et réserves — Salle, Murs").inputValue(), "Trace de choc près de la porte");
      assert.equal(await dlg.getByRole("checkbox").first().isChecked(), true);
    } finally { await c2.close(); }
  });

  await step("PHOTO : joindre, voir, supprimer", async () => {
    const { ctx, page } = await openPage("write", VIEWPORTS.tablet);
    try {
      const dlg = await openEdl(page);
      const gal = dlg.locator('input[type=file]:not([capture])');
      await gal.setInputFiles(PHOTO);
      const img = dlg.locator("section[aria-labelledby=edl-photos-entree] img");
      const img_ = img.first();
      await img.first().waitFor();
      await img_.scrollIntoViewIfNeeded(); // images « lazy » : chargées au défilement
      await page.waitForFunction(() => { const i = document.querySelector("section[aria-labelledby=edl-photos-entree] img"); return i && i.complete && i.naturalWidth > 0; });
      assert.match(await dlg.getByRole("heading", { name: /Photos/ }).innerText(), /1\/\d+/);
      await img.first().scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${SHOTS}/photo-tablette.png` });
      await dlg.getByRole("button", { name: "Supprimer" }).first().click();
      await dlg.getByText("Aucune photo.").waitFor();
      await gal.setInputFiles(PHOTO); // une photo reste jointe pour l'annexe imprimée
      await img.first().waitFor();
    } finally { await ctx.close(); }
  });

  // ───────── Signatures ─────────
  for (const [tag, vp, touch] of [["tablette", VIEWPORTS.tablet, false], ["telephone", VIEWPORTS.phone, true]]) {
    await step(`SIGNATURE (${tag}${touch ? ", touches CDP" : ", souris"}) : tracer, valider, verrouillage`, async () => {
      // Repart d'un passage non signé : on réouvre via l'API si nécessaire.
      const cur = (await req("GET", EDL, { cookie: cookies.write })).json.edl.entree;
      if (cur.signatures.locataire || cur.signatures.commune) {
        const reopened = cur.signatures.locataire && cur.signatures.commune;
        if (reopened) await req("POST", `${EDL}/entree/reopen`, { cookie: cookies.write, body: { confirm: true, reason: "Reprise du test e2e", revision: cur.revision } });
      }
      const { ctx, page } = await openPage("write", vp, touch);
      try {
        const dlg = await openEdl(page);
        for (const role of ["locataire", "commune"]) {
          const label = role === "locataire" ? "locataire" : "responsable communal";
          const block = dlg.locator("div.rounded-xl", { has: page.locator(`h4:text-is("Signature du ${label}")`) }).last();
          await block.scrollIntoViewIfNeeded();
          await block.getByLabel(/Nom du signataire/).fill(role === "locataire" ? "Alice Fictive" : "Denis Ecriture");
          const canvas = block.locator("canvas");
          const { before, after } = await sign(page, canvas, touch);
          assert.deepEqual(after, before, `${tag} : la page a défilé pendant le tracé (touch-action)`);
          await block.getByText("Signature tracée.").waitFor();
          const submit = block.getByRole("button", { name: "Valider la signature" });
          const sb = await submit.boundingBox();
          assert.ok(sb.height >= 47.5, `${tag} : bouton Valider ${Math.round(sb.height)} px`);
          if (role === "locataire") await page.screenshot({ path: `${SHOTS}/signature-trace-${tag}.png` });
          await submit.click();
          await dlg.getByAltText(role === "locataire" ? "Signature de Alice Fictive" : "Signature de Denis Ecriture").waitFor();
        }
        await dlg.getByText("signé par les deux parties").waitFor();
        assert.equal(await dlg.locator("canvas").count(), 0, "des cadres de signature restent après verrouillage");
        assert.equal(await dlg.getByRole("button", { name: "Bonne", exact: true }).first().isDisabled(), true, "grille modifiable après verrouillage");
        assert.equal(await dlg.getByLabel("Observations et réserves — Salle, Murs").isDisabled(), true);
        await dlg.getByRole("heading", { name: "Signatures" }).scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${SHOTS}/signature-verrouille-${tag}.png` });
        const api = (await req("GET", EDL, { cookie: cookies.write })).json.edl.entree;
        assert.ok(api.signatures.locataire?.png?.length > 500 && api.signatures.commune?.png?.length > 500, "signature vide côté serveur");
        // Le serveur refuse une modification d'un passage verrouillé.
        const put = await req("PUT", `${EDL}/entree`, { cookie: cookies.write, body: { revision: api.revision, lines: {}, consignes: {} } });
        assert.ok(put.status >= 400, `PUT sur passage verrouillé accepté (${put.status})`);
      } finally { await ctx.close(); }
    });
  }

  // ───────── Sortie : écart ─────────
  await step("SORTIE : Bonne → Mauvaise + observation, écart mis en évidence", async () => {
    // Préparer la sortie par l'API (copie de l'entrée en Bonne) puis changer une ligne dans l'interface.
    const { ctx, page } = await openPage("write", VIEWPORTS.tablet);
    try {
      const dlg = await openEdl(page);
      await dlg.getByRole("button", { name: /^Sortie/ }).click();
      await dlg.getByText(/Aucun écart pour l’instant/).waitFor();
      const sols = lineGroup(dlg, "Sols").first();
      await sols.getByRole("button", { name: "Mauvaise", exact: true }).click();
      await dlg.getByLabel("Observations et réserves — Salle, Sols").fill("Rayure profonde apparue");
      await dlg.getByText(/1 écart par rapport à l’entrée/).waitFor();
      await dlg.getByText("Écart : état dégradé").waitFor();
      const bg = await sols.evaluate((e) => getComputedStyle(e).borderLeftWidth);
      assert.equal(bg, "4px", "ligne d'écart non mise en évidence");
      await sols.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${SHOTS}/sortie-ecart-tablette.png` });
      await dlg.getByText(/Enregistré à/).waitFor({ timeout: 9000 });
    } finally { await ctx.close(); }
    const { ctx: c2, page: p2 } = await openPage("write", VIEWPORTS.phone, true);
    try {
      const dlg = await openEdl(p2);
      await dlg.getByRole("button", { name: /^Sortie/ }).click();
      await dlg.getByText("Écart : état dégradé").waitFor();
      await dlg.getByText("Écart : état dégradé").scrollIntoViewIfNeeded();
      await p2.screenshot({ path: `${SHOTS}/sortie-ecart-telephone.png` });
    } finally { await c2.close(); }
  });

  // ───────── Réouverture ─────────
  await step("RÉOUVERTURE : confirmation + motif, signatures effacées, journal", async () => {
    const { ctx, page } = await openPage("write", VIEWPORTS.tablet);
    try {
      const dlg = await openEdl(page);
      await dlg.getByRole("button", { name: /^Entrée/ }).click();
      await dlg.getByRole("button", { name: "Rouvrir ce passage…" }).click();
      const go = dlg.getByRole("button", { name: "Rouvrir le passage" });
      assert.equal(await go.isDisabled(), true, "réouverture possible sans motif ni confirmation");
      await dlg.getByLabel("Motif de la réouverture").fill("Erreur de saisie constatée");
      assert.equal(await go.isDisabled(), true, "réouverture possible sans confirmation");
      await dlg.getByRole("checkbox", { name: /Je confirme/ }).check();
      await go.click();
      await dlg.getByText("signé par les deux parties").waitFor({ state: "detached" });
      await dlg.locator("canvas").first().waitFor();
      const e = (await req("GET", EDL, { cookie: cookies.write })).json.edl.entree;
      assert.deepEqual(Object.keys(e.signatures), []);
      assert.equal(e.reopenings.at(-1).reason, "Erreur de saisie constatée");
      const audit = (await req("GET", `/api/salle-des-fetes/audit?reservationId=${id}`, { cookie: cookies.write })).text;
      assert.match(audit, /edl_reouverture/, "réouverture absente du journal");
    } finally { await ctx.close(); }
  });

  // ───────── Compte detail ─────────
  for (const [tag, vp] of [["tablette", VIEWPORTS.tablet], ["telephone", VIEWPORTS.phone]]) {
    await step(`DETAIL (${tag}) : consultation seule, photos visibles, aucun bouton d'écriture`, async () => {
      const { ctx, page } = await openPage("detail", vp);
      try {
        const dlg = await openEdl(page);
        assert.equal(await dlg.getByRole("button", { name: /^(Enregistrer|Valider la signature|Rouvrir|Supprimer|Prendre|Choisir)/ }).count(), 0, "bouton d'écriture visible");
        assert.equal(await dlg.locator("canvas, input[type=file]").count(), 0);
        assert.equal(await dlg.locator("textarea:not([disabled])").count(), 0, "champ modifiable");
        const img_ = dlg.locator("section[aria-labelledby=edl-photos-entree] img").first();
        await img_.waitFor();
        await img_.scrollIntoViewIfNeeded(); // images « lazy » : chargées au défilement
      await page.waitForFunction(() => { const i = document.querySelector("section[aria-labelledby=edl-photos-entree] img"); return i && i.complete && i.naturalWidth > 0; });
        await noOverflow(page, `detail ${tag}`);
      } finally { await ctx.close(); }
    });
  }

  // ───────── Formulaires : débordements et cibles tactiles ─────────
  for (const [tag, vp, touch] of [["telephone", VIEWPORTS.phone, true], ["tablette", VIEWPORTS.tablet, false], ["bureau", VIEWPORTS.desktop, false]]) {
    await step(`MISE EN PAGE (${tag}) : pas de débordement, cibles ≥ 48 px, boutons visibles`, async () => {
      const { ctx, page } = await openPage("write", vp, touch);
      try {
        const dlg = await openEdl(page);
        await page.screenshot({ path: `${SHOTS}/entree-formulaire-${tag}.png` });
        await noOverflow(page, `entrée ${tag}`);
        const small = await smallTargets(dlg);
        assert.deepEqual(small, [], `cibles < 48 px : ${small.join(" | ")}`);
        // barre d'enregistrement collante visible dans le cadre sans défiler
        const bar = dlg.getByRole("button", { name: /^Enregistrer/ });
        await bar.waitFor();
        const bb = await bar.boundingBox();
        assert.ok(bb && bb.y + bb.height <= vp.height + 1, `${tag} : bouton Enregistrer hors écran`);
        await dlg.getByRole("button", { name: /^Sortie/ }).click();
        await noOverflow(page, `sortie ${tag}`);
        await page.screenshot({ path: `${SHOTS}/sortie-formulaire-${tag}.png` });
        // Bout de page : signatures
        await dlg.getByRole("heading", { name: "Signatures" }).scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${SHOTS}/sortie-signatures-${tag}.png` });
      } finally { await ctx.close(); }
    });
  }

  // ───────── Impression A4 ─────────
  await step("IMPRESSION : A4, une page par passage, signatures et photos présentes", async () => {
    // Re-signer l'entrée par l'API pour que la fiche porte les deux signatures.
    let e = (await req("GET", EDL, { cookie: cookies.write })).json.edl.entree;
    const png = (() => { const c = fakePng(300, 100); return c.toString("base64"); })();
    for (const [role, name] of [["locataire", "Alice Fictive"], ["commune", "Denis Ecriture"]]) {
      const r = await req("POST", `${EDL}/entree/signature`, { cookie: cookies.write, body: { role, name, png, revision: e.revision } });
      assert.ok(r.status === 200 || r.status === 201, r.text.slice(0, 200));
      e = r.json.passage;
    }
    const { ctx, page } = await openPage("write", VIEWPORTS.tablet);
    await ctx.close();
    const ctx2 = await browser.newContext({ viewport: VIEWPORTS.tablet, locale: "fr-FR", timezoneId: "Europe/Paris" });
    await ctx2.addCookies(sessionCookies(cookies.write));
    try {
      const p = await ctx2.newPage();
      for (const [kind, expectedPages, withPhoto] of [["entree", 2, true], ["sortie", 1, false]]) {
        await p.goto(`${BASE}${PRINT}?passage=${kind}`);
        await p.locator("article.edl-sheet").waitFor();
        await p.waitForFunction(() => [...document.images].every((i) => i.complete));
        await p.screenshot({ path: `${SHOTS}/impression-ecran-${kind}.png`, fullPage: true });
        await p.emulateMedia({ media: "print" });
        const file = `${SHOTS}/etat-des-lieux-${kind}.pdf`;
        await p.pdf({ path: file, format: "A4", preferCSSPageSize: true, printBackground: true });
        const n = pdfPages(file);
        await pagesToPng(p, file, Math.max(n, expectedPages));
        assert.equal(n, expectedPages, `${kind} : ${n} page(s) A4 au lieu de ${expectedPages}`);
        // Éléments masqués / présents en impression
        assert.equal(await p.locator("header:visible, footer:visible, nav:visible").count(), 0, "en-tête/pied du site imprimés");
        assert.ok(await p.locator('article.edl-sheet img[alt^="Signature"]').count() >= (kind === "entree" ? 2 : 0), "signatures absentes");
        if (withPhoto) assert.ok(await p.locator('article.edl-sheet section.edl-annex img').count() >= 1, "photos absentes de l'annexe");
        // Pas de débordement horizontal de la fiche A4 (≈ 190 mm = 718 px à 96 dpi).
        const w = await p.evaluate(() => [document.querySelector("article.edl-sheet").scrollWidth, document.querySelector("article.edl-sheet").clientWidth]);
        assert.ok(w[0] <= w[1] + 1, `${kind} : fiche plus large que la page (${w[0]} > ${w[1]})`);
        await p.emulateMedia({ media: "screen" });
      }
      // Les deux passages ensemble : une page par passage + annexe.
      await p.goto(`${BASE}${PRINT}`);
      await p.locator("article.edl-sheet").first().waitFor();
      await p.waitForFunction(() => [...document.images].every((i) => i.complete));
      await p.emulateMedia({ media: "print" });
      await p.pdf({ path: `${SHOTS}/etat-des-lieux-complet.pdf`, format: "A4", preferCSSPageSize: true, printBackground: true });
      assert.equal(pdfPages(`${SHOTS}/etat-des-lieux-complet.pdf`), 3, "entrée (2 pages avec annexe) + sortie (1 page)");
    } finally { await ctx2.close(); }
  });

  await step("IMPRESSION : captures de la fiche à l'écran téléphone / bureau", async () => {
    for (const [tag, vp] of [["telephone", VIEWPORTS.phone], ["bureau", VIEWPORTS.desktop]]) {
      const ctx = await browser.newContext({ viewport: vp, locale: "fr-FR", timezoneId: "Europe/Paris" });
      await ctx.addCookies(sessionCookies(cookies.write));
      try {
        const p = await ctx.newPage();
        await p.goto(`${BASE}${PRINT}?passage=sortie`);
        await p.locator("article.edl-sheet").waitFor();
        await noOverflow(p, `fiche ${tag}`);
        await p.screenshot({ path: `${SHOTS}/impression-ecran-sortie-${tag}.png`, fullPage: true });
      } finally { await ctx.close(); }
    }
  });
} catch (e) {
  failed++;
  console.log(`FAIL ${e.stack ?? e.message}`);
} finally {
  await browser?.close();
  stop();
}
console.log(failed ? `\n${failed} échec(s)` : `\nTous les contrôles passent. Captures et PDF : ${SHOTS}`);
process.exit(failed ? 1 : 0);
