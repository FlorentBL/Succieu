"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Notice, TextField, focusRing } from "@/components/bureau/fields";
import { ApiError, call } from "@/components/bureau/api";
import {
  SIGN_ROLES, SIGN_ROLE_LABEL, STATE_LABEL, isLocked, lineGap, passageState,
  type Edl, type EdlLine, type EdlPassage, type SignRole,
} from "@/lib/salle-des-fetes/edl";
import {
  EDL_CONSIGNES, EDL_KINDS, EDL_KIND_LABEL, EDL_LIMITS, EDL_SECTIONS, EDL_TITLE, PROPRETE, PROPRETE_LABEL, lineId,
  type EdlKind,
} from "@/lib/salle-des-fetes/edl-grid";
import { longDate } from "./format";
import { Modal, ModalHeader } from "./Modal";
import { SignaturePad } from "./SignaturePad";

export type EdlReservation = { id: string; name?: string; purpose?: string; startDate: string; endDate: string };

const base = (id: string) => `/api/salle-des-fetes/reservations/${encodeURIComponent(id)}/edl`;
const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const hhmm = (d = new Date()) => d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
const stamp = (iso: string) => new Date(iso).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" });

type Draft = { lines: Record<string, EdlLine>; consignes: Record<string, boolean> };
const draftOf = (p?: EdlPassage): Draft => ({ lines: structuredClone(p?.lines ?? {}), consignes: { ...(p?.consignes ?? {}) } });
const key = (d: Draft) => JSON.stringify(d);

/** Progression lisible d'un état des lieux (boutons et en-têtes). */
export function progressText(edl?: Edl): string {
  return EDL_KINDS.map((k) => `${k === "entree" ? "Entrée" : "Sortie"} : ${STATE_LABEL[passageState(edl?.[k])]}`).join(" · ");
}

export function EdlDialog({ reservation, canWrite, initialKind, onClose, onProgress }: {
  reservation: EdlReservation; canWrite: boolean; initialKind?: EdlKind; onClose: () => void; onProgress?: (e: Edl) => void;
}) {
  const [edl, setEdl] = useState<Edl | null>(null);
  const [kind, setKind] = useState<EdlKind>(initialKind ?? "entree");
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const dirty = useRef(false);

  const load = useCallback(async () => {
    try {
      const { edl: e } = await call<{ edl: Edl }>(base(reservation.id));
      setEdl(e);
      onProgress?.(e);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "État des lieux indisponible.");
    }
  }, [reservation.id, onProgress]);
  useEffect(() => { void load(); }, [load]);

  const update = (p: EdlPassage) => setEdl((cur) => {
    const next = { ...(cur ?? { reservationId: reservation.id }), [p.kind]: p } as Edl;
    onProgress?.(next);
    return next;
  });
  const requestClose = () => {
    if (dirty.current && !window.confirm("Des modifications ne sont pas enregistrées. Fermer quand même ?")) return;
    onClose();
  };

  return (
    <Modal labelledBy="edl-title" onClose={requestClose} wide>
      <ModalHeader id="edl-title" kicker={reservation.purpose || "Réservation"} title={EDL_TITLE} onClose={requestClose} />
      <dl className="grid gap-x-6 gap-y-1 rounded-xl bg-canvas p-3 text-[0.95rem] sm:grid-cols-2">
        <div><dt className="inline font-semibold">Réservation n° </dt><dd className="inline">{reservation.id}</dd></div>
        <div><dt className="inline font-semibold">Locataire : </dt><dd className="inline">{reservation.name || "—"}</dd></div>
        <div><dt className="inline font-semibold">Date d’entrée : </dt><dd className="inline">{longDate(reservation.startDate)}</dd></div>
        <div><dt className="inline font-semibold">Date de sortie : </dt><dd className="inline">{longDate(reservation.endDate)}</dd></div>
      </dl>
      {error && !edl ? <div className="mt-3"><Notice tone="error">{error}</Notice></div> : null}
      {!edl && !error ? <p className="mt-4 text-ink-muted" role="status">Chargement de l’état des lieux…</p> : null}
      {edl ? (
        <>
          <div role="group" aria-label="Passage" className="mt-4 flex flex-wrap gap-2">
            {EDL_KINDS.map((k) => (
              <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}
                className={`min-h-12 rounded-full border px-5 font-semibold ${focusRing} ${kind === k ? "border-moss-dark bg-moss-dark text-white" : "border-ink-subtle/50 bg-surface hover:bg-pre-pale"}`}>
                {EDL_KIND_LABEL[k]} — {STATE_LABEL[passageState(edl[k])]}
              </button>
            ))}
          </div>
          <PassageEditor
            key={`${kind}-${version}`}
            kind={kind}
            resId={reservation.id}
            resName={reservation.name ?? ""}
            passage={edl[kind]}
            entree={edl.entree}
            canWrite={canWrite}
            onServer={update}
            onDirty={(d) => { dirty.current = d; }}
            onReload={async () => { await load(); setVersion((v) => v + 1); }}
          />
        </>
      ) : null}
    </Modal>
  );
}

const btnChoice = (on: boolean, bad: boolean) =>
  `min-h-12 min-w-24 rounded-xl border-2 px-4 font-semibold ${focusRing} disabled:cursor-not-allowed ${
    on ? (bad ? "border-tuile bg-tuile text-white" : "border-moss-dark bg-moss-dark text-white") : "border-ink-subtle/50 bg-surface hover:bg-pre-pale disabled:hover:bg-surface"
  }`;

function PassageEditor({ kind, resId, resName, passage, entree, canWrite, onServer, onDirty, onReload }: {
  kind: EdlKind; resId: string; resName: string; passage?: EdlPassage; entree?: EdlPassage; canWrite: boolean;
  onServer: (p: EdlPassage) => void; onDirty: (d: boolean) => void; onReload: () => Promise<void>;
}) {
  const locked = isLocked(passage);
  const editable = canWrite && !locked;
  const [draft, setDraft] = useState<Draft>(() => draftOf(passage));
  const [savedKey, setSavedKey] = useState(() => key(draftOf(passage)));
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [stale, setStale] = useState(false);
  const [savedAt, setSavedAt] = useState(passage ? hhmm(new Date(passage.updatedAt)) : "");
  const dirty = key(draft) !== savedKey;
  const hasSignature = !!passage && Object.keys(passage.signatures).length > 0;
  const rev = passage?.revision ?? 0;

  useEffect(() => { onDirty(dirty && editable); return () => onDirty(false); }, [dirty, editable, onDirty]);
  useEffect(() => {
    if (!dirty || !editable) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty, editable]);

  function onFail(e: unknown) {
    if (e instanceof ApiError) {
      setError(e.message);
      setStale(e.code === "stale_revision");
    } else setError("Erreur inattendue.");
  }

  const save = useCallback(async (): Promise<EdlPassage | null> => {
    setBusy("save");
    setError("");
    setStale(false);
    const sent = key(draft);
    try {
      const { passage: p } = await call<{ passage: EdlPassage }>(`${base(resId)}/${kind}`, json("PUT", { revision: rev, ...draft }));
      onServer(p);
      setSavedKey(sent);
      setSavedAt(hhmm());
      return p;
    } catch (e) {
      onFail(e);
      return null;
    } finally {
      setBusy("");
    }
  }, [draft, resId, kind, rev, onServer]);

  // Brouillon enregistré au fil de l'eau (sauf si des signatures existent : les enregistrer les effacerait).
  const saveRef = useRef(save);
  saveRef.current = save;
  const canAuto = dirty && editable && !hasSignature && !busy && !stale;
  useEffect(() => {
    if (!canAuto) return;
    const t = window.setTimeout(() => void saveRef.current(), 3000);
    return () => window.clearTimeout(t);
  }, [canAuto, draft]);

  const setLine = (id: string, patch: Partial<EdlLine>) =>
    setDraft((d) => {
      const line = { ...d.lines[id], ...patch };
      if (!line.proprete) delete line.proprete;
      if (!line.observations) delete line.observations;
      const lines = { ...d.lines };
      if (line.proprete || line.observations !== undefined) lines[id] = line;
      else delete lines[id];
      return { ...d, lines };
    });
  const setConsigne = (k: string, v: boolean) => setDraft((d) => ({ ...d, consignes: { ...d.consignes, [k]: v } }));

  async function ensureSaved(): Promise<EdlPassage | null> {
    if (passage && !dirty) return passage;
    return save();
  }

  async function addPhoto(files: File[]) {
    if (!files.length) return;
    setError("");
    const saved = await ensureSaved();
    if (!saved) return;
    for (const f of files) {
      setBusy("photo");
      try {
        const fd = new FormData();
        fd.append("file", f);
        const { passage: p } = await call<{ passage: EdlPassage }>(`${base(resId)}/${kind}/photos`, { method: "POST", body: fd });
        onServer(p);
      } catch (e) {
        onFail(e);
        break;
      } finally {
        setBusy("");
      }
    }
  }
  async function removePhoto(id: string) {
    if (!window.confirm("Supprimer cette photo ?")) return;
    setBusy("photo");
    try {
      const { passage: p } = await call<{ passage: EdlPassage }>(`${base(resId)}/${kind}/photos/${id}`, { method: "DELETE" });
      onServer(p);
    } catch (e) {
      onFail(e);
    } finally {
      setBusy("");
    }
  }

  const gapOf = (id: string) => (kind === "sortie" ? lineGap(entree?.lines[id], draft.lines[id]) : null);
  const nGaps = kind === "sortie" ? EDL_SECTIONS.flatMap((s) => s.lines.map((l) => lineId(s.key, l.key))).filter((id) => gapOf(id)?.ecart).length : 0;

  return (
    <div className="mt-4">
      {error ? (
        <div className="mb-3">
          <Notice tone="error">
            {error}
            {stale ? <> <button type="button" className={`ml-2 underline ${focusRing}`} onClick={() => void onReload()}>Recharger la dernière version</button> (vos saisies non enregistrées seront perdues)</> : null}
          </Notice>
        </div>
      ) : null}
      {locked ? (
        <Notice tone="success">
          Passage <strong>signé par les deux parties</strong> et verrouillé : il ne peut plus être modifié, sauf réouverture explicite.
        </Notice>
      ) : null}
      {kind === "sortie" ? (
        <p className="mt-3 text-[0.95rem]" role="status">
          {entree ? <>À côté de chaque ligne figure l’état noté à l’entrée. </> : <strong>Aucun état des lieux d’entrée enregistré : pas de comparaison possible. </strong>}
          {nGaps ? <strong className="text-tuile">{nGaps} écart{nGaps > 1 ? "s" : ""} par rapport à l’entrée.</strong> : entree ? "Aucun écart pour l’instant." : null}
        </p>
      ) : null}

      {EDL_SECTIONS.map((s) => (
        <fieldset key={s.key} className="mt-5 rounded-xl border border-border-subtle p-3 sm:p-4">
          <legend className="px-2 font-display text-lg font-bold">{s.label}</legend>
          <div className="divide-y divide-border-subtle">
            {s.lines.map((l) => {
              const id = lineId(s.key, l.key);
              const cur = draft.lines[id];
              const gap = gapOf(id);
              const before = entree?.lines[id];
              return (
                <div key={id} className={`grid gap-2 py-3 lg:grid-cols-[11rem_auto_1fr] lg:items-start ${gap?.ecart ? "-mx-2 rounded-lg border-l-4 border-tuile bg-tuile-pale px-2" : ""}`}>
                  <div>
                    <span id={`edl-${id}`} className="font-semibold">{l.label}</span>
                    {gap?.ecart ? <span className="mt-0.5 block text-sm font-bold text-tuile">Écart : {gap.degradation ? "état dégradé" : "nouvelle observation"}</span> : null}
                    {kind === "sortie" && entree ? (
                      <span className="mt-0.5 block text-sm text-ink-muted">
                        À l’entrée : {before?.proprete ? PROPRETE_LABEL[before.proprete] : "non renseigné"}{before?.observations ? ` — ${before.observations}` : ""}
                      </span>
                    ) : null}
                  </div>
                  <div role="group" aria-labelledby={`edl-${id}`} className="flex gap-2">
                    {PROPRETE.map((v) => (
                      <button key={v} type="button" disabled={!editable} aria-pressed={cur?.proprete === v} className={btnChoice(cur?.proprete === v, v === "mauvaise")}
                        onClick={() => setLine(id, { proprete: cur?.proprete === v ? undefined : v })}>
                        {PROPRETE_LABEL[v]}
                      </button>
                    ))}
                  </div>
                  <textarea
                    aria-label={`Observations et réserves — ${s.label}, ${l.label}`}
                    placeholder="Observations & réserves"
                    rows={1}
                    maxLength={EDL_LIMITS.observations}
                    disabled={!editable}
                    value={cur?.observations ?? ""}
                    onChange={(e) => setLine(id, { observations: e.target.value })}
                    className={`block min-h-12 w-full rounded-xl border border-ink-subtle/60 bg-surface px-3 py-2.5 text-base disabled:bg-canvas ${focusRing}`}
                  />
                </div>
              );
            })}
          </div>
        </fieldset>
      ))}

      <fieldset className="mt-5 rounded-xl border border-border-subtle p-3 sm:p-4">
        <legend className="px-2 font-display text-lg font-bold">Consignes</legend>
        <ul className="grid gap-1 sm:grid-cols-2">
          {EDL_CONSIGNES.map((c) => (
            <li key={c.key}>
              <label className={`flex min-h-12 items-center gap-3 rounded-lg px-1 ${editable ? "cursor-pointer" : ""}`}>
                <input type="checkbox" disabled={!editable} checked={!!draft.consignes[c.key]} onChange={(e) => setConsigne(c.key, e.target.checked)} className="h-6 w-6 shrink-0 accent-[var(--color-moss-dark)]" />
                <span>{c.label}{"warning" in c ? <> — <strong>{c.warning}</strong></> : null}</span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>

      {canWrite ? (
        <div className="sticky bottom-0 z-10 mt-4 flex flex-wrap items-center gap-3 border-t border-border-subtle bg-surface py-3">
          <Button type="button" onClick={() => void save()} disabled={!editable || busy !== "" || (!dirty && !!passage)}>
            {busy === "save" ? "Enregistrement…" : passage ? "Enregistrer" : "Enregistrer le brouillon"}
          </Button>
          <span className="text-sm text-ink-muted" role="status" aria-live="polite">
            {!editable ? "" : dirty ? (hasSignature ? "Modifications non enregistrées — enregistrer effacera les signatures déjà posées." : "Modifications non enregistrées (enregistrement automatique dans quelques secondes)…") : savedAt ? `Enregistré à ${savedAt}.` : "Rien d’enregistré pour l’instant."}
          </span>
        </div>
      ) : null}

      <PhotosSection passage={passage} resId={resId} kind={kind} editable={editable} busy={busy === "photo"} onAdd={addPhoto} onRemove={removePhoto} />

      <SignaturesSection
        passage={passage} resId={resId} kind={kind} resName={resName} canWrite={canWrite} dirty={dirty}
        onServer={onServer} onFail={onFail} onError={setError}
      />

      {passage ? (
        <p className="mt-5">
          <a href={`/espace-bureau/salle-des-fetes/etat-des-lieux/${encodeURIComponent(resId)}?passage=${kind}`} target="_blank" rel="noopener"
            className={`inline-flex min-h-12 items-center rounded-full border border-ink-subtle/50 bg-surface px-5 font-semibold hover:bg-pre-pale ${focusRing}`}>
            Imprimer / PDF
          </a>
        </p>
      ) : null}
    </div>
  );
}

function PhotosSection({ passage, resId, kind, editable, busy, onAdd, onRemove }: {
  passage?: EdlPassage; resId: string; kind: EdlKind; editable: boolean; busy: boolean;
  onAdd: (f: File[]) => void; onRemove: (id: string) => void;
}) {
  const n = passage?.photos.length ?? 0;
  const full = n >= EDL_LIMITS.photos;
  const label = `inline-flex min-h-12 cursor-pointer items-center rounded-full border border-ink-subtle/50 bg-surface px-5 font-semibold hover:bg-pre-pale focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--color-focus)] ${busy || full ? "pointer-events-none opacity-60" : ""}`;
  return (
    <section className="mt-6" aria-labelledby={`edl-photos-${kind}`}>
      <h3 id={`edl-photos-${kind}`} className="font-display text-lg font-bold">Photos ({n}/{EDL_LIMITS.photos})</h3>
      {editable ? (
        <div className="mt-2 flex flex-wrap gap-2">
          <label className={label}>
            <input type="file" accept="image/*" capture="environment" className="sr-only" disabled={busy || full} onChange={(e) => { const picked = Array.from(e.target.files ?? []); e.target.value = ""; onAdd(picked); }} />
            Prendre une photo
          </label>
          <label className={label}>
            <input type="file" accept="image/*" multiple className="sr-only" disabled={busy || full} onChange={(e) => { const picked = Array.from(e.target.files ?? []); e.target.value = ""; onAdd(picked); }} />
            Choisir dans la galerie
          </label>
          {busy ? <span className="self-center text-sm text-ink-muted" role="status">Envoi de la photo…</span> : null}
        </div>
      ) : null}
      {n === 0 ? <p className="mt-2 text-ink-muted">Aucune photo.</p> : (
        <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {passage!.photos.map((p, i) => (
            <li key={p.id} className="rounded-xl border border-border-subtle p-2">
              <a href={`/api/salle-des-fetes/reservations/${encodeURIComponent(resId)}/edl/${kind}/photos/${p.id}`} target="_blank" rel="noopener">
                {/* eslint-disable-next-line @next/next/no-img-element -- servie par la route protégée, hors optimiseur */}
                <img src={`/api/salle-des-fetes/reservations/${encodeURIComponent(resId)}/edl/${kind}/photos/${p.id}`} alt={p.legend || `Photo ${i + 1}`} loading="lazy" className="aspect-[4/3] w-full rounded-lg object-cover" />
              </a>
              <p className="mt-1 text-sm">{p.legend || `Photo ${i + 1}`}</p>
              <p className="text-xs text-ink-muted">{stamp(p.at)}</p>
              {editable ? <Button type="button" variant="ghost" className="mt-1 w-full" onClick={() => onRemove(p.id)} disabled={busy}>Supprimer</Button> : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function SignaturesSection({ passage, resId, kind, resName, canWrite, dirty, onServer, onFail, onError }: {
  passage?: EdlPassage; resId: string; kind: EdlKind; resName: string; canWrite: boolean; dirty: boolean;
  onServer: (p: EdlPassage) => void; onFail: (e: unknown) => void; onError: (m: string) => void;
}) {
  const locked = isLocked(passage);
  const [reopen, setReopen] = useState(false);
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);

  async function doReopen() {
    setBusy(true);
    onError("");
    try {
      const { passage: p } = await call<{ passage: EdlPassage }>(`${base(resId)}/${kind}/reopen`, json("POST", { confirm: confirmed, reason, revision: passage!.revision }));
      onServer(p);
      setReopen(false);
      setReason("");
      setConfirmed(false);
    } catch (e) {
      onFail(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-6" aria-labelledby={`edl-sign-${kind}`}>
      <h3 id={`edl-sign-${kind}`} className="font-display text-lg font-bold">Signatures</h3>
      <p className="text-sm text-ink-muted">État des lieux fait en 2 exemplaires : un pour la commune, le second remis au locataire.</p>
      {!passage && canWrite ? <p className="mt-2 text-ink-muted">Enregistrez le passage pour pouvoir le signer.</p> : null}
      <div className="mt-3 grid gap-4 lg:grid-cols-2">
        {SIGN_ROLES.map((role) => (
          <SignBlock key={role} role={role} passage={passage} resId={resId} kind={kind} defaultName={role === "locataire" ? resName : ""}
            canSign={canWrite && !!passage && !locked && !dirty} dirty={dirty} onServer={onServer} onFail={onFail} onError={onError} />
        ))}
      </div>
      {locked && canWrite ? (
        <div className="mt-4">
          {!reopen ? (
            <Button type="button" variant="ghost" onClick={() => setReopen(true)}>Rouvrir ce passage…</Button>
          ) : (
            <div className="rounded-xl border border-tuile/50 bg-tuile-pale p-4">
              <p className="font-semibold">Rouvrir ce passage signé</p>
              <p className="text-sm">Les deux signatures seront effacées et le passage redeviendra modifiable. L’action est journalisée avec votre nom et le motif.</p>
              <div className="mt-3"><TextField id={`reopen-${kind}`} label="Motif de la réouverture" value={reason} onChange={setReason} /></div>
              <label className="mt-3 flex min-h-12 cursor-pointer items-center gap-3">
                <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="h-6 w-6 accent-[var(--color-moss-dark)]" />
                <span>Je confirme la réouverture et l’effacement des signatures</span>
              </label>
              <div className="mt-3 flex flex-wrap gap-3">
                <Button type="button" onClick={() => void doReopen()} disabled={busy || !confirmed || reason.trim().length < EDL_LIMITS.reasonMin}>Rouvrir le passage</Button>
                <Button type="button" variant="ghost" onClick={() => setReopen(false)}>Annuler</Button>
              </div>
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}

function SignBlock({ role, passage, resId, kind, defaultName, canSign, dirty, onServer, onFail, onError }: {
  role: SignRole; passage?: EdlPassage; resId: string; kind: EdlKind; defaultName: string; canSign: boolean; dirty: boolean;
  onServer: (p: EdlPassage) => void; onFail: (e: unknown) => void; onError: (m: string) => void;
}) {
  const sig = passage?.signatures[role];
  const [name, setName] = useState(defaultName);
  const [png, setPng] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [padKey, setPadKey] = useState(0);
  const id = `sign-${kind}-${role}`;

  async function submit() {
    if (!png) return;
    setBusy(true);
    onError("");
    try {
      const { passage: p } = await call<{ passage: EdlPassage }>(`${base(resId)}/${kind}/signature`, json("POST", { role, name, png, revision: passage!.revision }));
      onServer(p);
      setPng(null);
      setPadKey((k) => k + 1);
    } catch (e) {
      onFail(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-border-subtle p-3">
      <h4 className="font-semibold">Signature du {SIGN_ROLE_LABEL[role].toLowerCase()}</h4>
      {sig ? (
        <div className="mt-2">
          {/* eslint-disable-next-line @next/next/no-img-element -- PNG en base64 */}
          <img src={`data:image/png;base64,${sig.png}`} alt={`Signature de ${sig.name}`} className="h-24 rounded-lg border border-border-subtle bg-white" />
          <p className="mt-1 text-sm">{sig.name} — {stamp(sig.at)}</p>
        </div>
      ) : !canSign ? (
        <p className="mt-2 text-ink-muted">{dirty ? "Enregistrez les modifications avant de signer." : "Pas encore signé."}</p>
      ) : null}
      {canSign ? (
        <div className="mt-3">
          {sig ? <p className="mb-2 text-sm text-ink-muted">Signer à nouveau remplace cette signature.</p> : null}
          <TextField id={id} label={`Nom du signataire (${SIGN_ROLE_LABEL[role].toLowerCase()})`} value={name} onChange={setName} />
          <div className="mt-3"><SignaturePad key={padKey} label={`Signature du ${SIGN_ROLE_LABEL[role].toLowerCase()}`} onChange={setPng} /></div>
          <Button type="button" className="mt-3" onClick={() => void submit()} disabled={busy || !png || name.trim().length < EDL_LIMITS.nameMin}>
            {busy ? "Enregistrement…" : "Valider la signature"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/** Bouton « État des lieux » avec l'avancement (entrée / sortie) ; ouvre l'écran de saisie ou de consultation. */
export function EdlButton({ reservation, canWrite }: { reservation: EdlReservation; canWrite: boolean }) {
  const [edl, setEdl] = useState<Edl | undefined>();
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    call<{ edl: Edl }>(base(reservation.id)).then((r) => live && setEdl(r.edl)).catch(() => live && setFailed(true));
    return () => { live = false; };
  }, [reservation.id]);
  return (
    <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-border-subtle bg-canvas p-3">
      <Button type="button" onClick={() => setOpen(true)}>État des lieux</Button>
      <span className="text-[0.95rem]" role="status">{failed ? "Avancement indisponible." : edl ? progressText(edl) : "Chargement…"}</span>
      {open ? <EdlDialog reservation={reservation} canWrite={canWrite} onClose={() => setOpen(false)} onProgress={setEdl} /> : null}
    </div>
  );
}
