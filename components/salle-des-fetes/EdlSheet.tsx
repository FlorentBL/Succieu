import { diffPassages, SIGN_ROLES, SIGN_ROLE_LABEL, type EdlPassage } from "@/lib/salle-des-fetes/edl";
import {
  EDL_CONSIGNES, EDL_COPIES_NOTE, EDL_KIND_LABEL, EDL_SECTIONS, EDL_TITLE, PROPRETE, PROPRETE_LABEL, lineId, type EdlKind,
} from "@/lib/salle-des-fetes/edl-grid";
import { longDate } from "./format";

const box = (on: boolean) => (on ? "☒" : "☐");
const stamp = (iso: string) => new Date(iso).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Paris" });

/**
 * Fiche d'un passage, fidèle à la fiche papier : en-tête, grille (propreté Bonne / Mauvaise + observations & réserves),
 * consignes, mention des deux exemplaires, signatures. Une page A4 par passage, puis les photos en annexe.
 * Composant serveur (aucun état) : rendu à l'écran et à l'impression.
 */
export function EdlSheet({ kind, passage, entree, reservation }: {
  kind: EdlKind; passage: EdlPassage; entree?: EdlPassage;
  reservation: { id: string; name?: string; startDate: string; endDate: string };
}) {
  const gaps = kind === "sortie" ? diffPassages(entree, passage) : {};
  const photoUrl = (id: string) => `/api/salle-des-fetes/reservations/${encodeURIComponent(reservation.id)}/edl/${kind}/photos/${id}`;
  return (
    <article className="edl-sheet mb-8 rounded-xl border border-border-subtle bg-surface p-5 text-[0.92rem] print:mb-0 print:rounded-none print:border-0 print:p-0 print:text-[8.5pt]">
      <div className="flex items-start justify-between gap-4 border-b-2 border-ink pb-2">
        <div>
          <h1 className="font-display text-xl font-bold print:text-[13pt]">{EDL_TITLE}</h1>
          <p className="font-semibold">{EDL_KIND_LABEL[kind]}</p>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element -- logo statique du site */}
        <img src="/logo-succieu-trim.png" alt="Succieu" className="h-12 w-auto print:h-10" />
      </div>
      <dl className="mt-2 grid gap-x-6 gap-y-0.5 sm:grid-cols-2 print:grid-cols-2">
        <div><dt className="inline font-semibold">Réservation n° </dt><dd className="inline">{reservation.id}</dd></div>
        <div><dt className="inline font-semibold">Locataire : </dt><dd className="inline">{reservation.name || "—"}</dd></div>
        <div><dt className="inline font-semibold">Date d’entrée : </dt><dd className="inline">{longDate(reservation.startDate)}</dd></div>
        <div><dt className="inline font-semibold">Date de sortie : </dt><dd className="inline">{longDate(reservation.endDate)}</dd></div>
      </dl>

      <div className="mt-3 overflow-x-auto print:overflow-visible">
      <table className="w-full min-w-[34rem] border-collapse print:min-w-0">
        <thead>
          <tr className="bg-canvas text-left print:bg-transparent">
            <th className="border border-ink/40 px-1.5 py-1">&nbsp;</th>
            {PROPRETE.map((p) => <th key={p} className="w-16 border border-ink/40 px-1 py-1 text-center">{PROPRETE_LABEL[p]}</th>)}
            {kind === "sortie" ? <th className="w-40 border border-ink/40 px-1.5 py-1">À l’entrée</th> : null}
            <th className="border border-ink/40 px-1.5 py-1">Observations &amp; réserves</th>
          </tr>
        </thead>
        {EDL_SECTIONS.map((s) => (
          <tbody key={s.key} className="break-inside-avoid">
            <tr><th colSpan={kind === "sortie" ? 5 : 4} className="border border-ink/40 bg-pre-pale px-1.5 py-0.5 print:py-0 text-left print:bg-[#eee]">{s.label}</th></tr>
            {s.lines.map((l) => {
              const id = lineId(s.key, l.key);
              const cur = passage.lines[id];
              const before = entree?.lines[id];
              const gap = gaps[id];
              return (
                <tr key={id} className={gap ? "font-semibold" : ""}>
                  <td className="border border-ink/40 px-1.5 py-0.5 print:py-0">{l.label}{gap ? <span className="ml-1 text-tuile print:text-black">◄ écart</span> : null}</td>
                  {PROPRETE.map((p) => <td key={p} className="border border-ink/40 text-center text-base print:leading-tight">{box(cur?.proprete === p)}</td>)}
                  {kind === "sortie" ? (
                    <td className="border border-ink/40 px-1.5 py-0.5 print:py-0 text-[0.85em] font-normal">
                      {before?.proprete ? PROPRETE_LABEL[before.proprete] : "—"}{before?.observations ? ` · ${before.observations}` : ""}
                    </td>
                  ) : null}
                  <td className={`whitespace-pre-wrap border border-ink/40 px-1.5 py-0.5 print:py-0 ${gap ? "bg-tuile-pale print:bg-[#f3f3f3]" : ""}`}>{cur?.observations ?? ""}</td>
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>
      </div>

      <h2 className="mt-3 font-bold">Consignes</h2>
      <ul className="grid gap-x-6 sm:grid-cols-2 print:grid-cols-2">
        {EDL_CONSIGNES.map((c) => (
          <li key={c.key}>{box(!!passage.consignes[c.key])} {c.label}{"warning" in c ? <> — <strong>{c.warning}</strong></> : null}</li>
        ))}
      </ul>

      <p className="mt-3 font-semibold">{EDL_COPIES_NOTE}</p>
      <div className="mt-2 grid gap-6 sm:grid-cols-2 print:grid-cols-2">
        {SIGN_ROLES.map((role) => {
          const sig = passage.signatures[role];
          return (
            <div key={role} className="break-inside-avoid">
              <p className="font-semibold">Signature du {SIGN_ROLE_LABEL[role].toLowerCase()}</p>
              <div className="flex h-20 items-center rounded border border-ink/40 bg-white print:h-[18mm]">
                {sig ? (
                  // eslint-disable-next-line @next/next/no-img-element -- PNG en base64
                  <img src={`data:image/png;base64,${sig.png}`} alt={`Signature de ${sig.name}`} className="max-h-full max-w-full" />
                ) : null}
              </div>
              <p className="text-[0.85em]">{sig ? `${sig.name} — ${stamp(sig.at)}` : "Non signé"}</p>
            </div>
          );
        })}
      </div>

      {passage.photos.length ? (
        <section className="edl-annex mt-6 break-before-page">
          <h2 className="font-bold">Annexe — photos ({passage.photos.length}) · {EDL_KIND_LABEL[kind]} · réservation {reservation.id}</h2>
          <ul className="mt-2 grid grid-cols-3 gap-3 print:grid-cols-4">
            {passage.photos.map((p, i) => (
              <li key={p.id} className="break-inside-avoid">
                {/* eslint-disable-next-line @next/next/no-img-element -- route protégée */}
                <img src={photoUrl(p.id)} alt={p.legend || `Photo ${i + 1}`} className="aspect-[4/3] w-full rounded border border-ink/30 object-cover" />
                <p className="text-[0.85em]">{i + 1}. {p.legend || "Photo"} — {stamp(p.at)}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </article>
  );
}
