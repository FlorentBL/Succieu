import Link from "next/link";
import { notFound } from "next/navigation";
import { EdlPrintButton } from "@/components/salle-des-fetes/EdlPrintButton";
import { EdlSheet } from "@/components/salle-des-fetes/EdlSheet";
import { PageShell } from "@/components/ui/PageShell";
import { AppError } from "@/lib/content/errors";
import { requireModulePage } from "@/lib/hub/page-guards";
import { isKind } from "@/lib/salle-des-fetes/edl";
import { getEdl } from "@/lib/salle-des-fetes/edl-store";
import { EDL_KINDS } from "@/lib/salle-des-fetes/edl-grid";
import { getReservation } from "@/lib/salle-des-fetes/store";
import type { Reservation } from "@/lib/salle-des-fetes/types";

export const dynamic = "force-dynamic";

/** Vue imprimable (A4) de l'état des lieux : « detail » ou « write » ; « Occupation » est renvoyée au planning. */
export default async function EdlPrintPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ passage?: string }> }) {
  const { level } = await requireModulePage("salle-des-fetes");
  if (level === "read") notFound();
  const { id } = await params;
  const { passage } = await searchParams;
  let res: Reservation;
  let edl;
  try {
    res = (await getReservation(id, true)) as Reservation;
    edl = await getEdl(id);
  } catch (e) {
    if (e instanceof AppError && e.code === "not_found") notFound();
    throw e;
  }
  const kinds = isKind(passage) ? [passage] : EDL_KINDS;
  const shown = kinds.filter((k) => edl[k]);
  return (
    <PageShell className="pb-16 pt-6 print:max-w-none print:p-0">
      {/* Impression A4 : en-tête, navigation et pied du site masqués, une page par passage. */}
      <style>{`@media print { header, footer, nav { display: none !important; } @page { size: A4; margin: 10mm; } .edl-sheet { break-after: page; } .edl-sheet:last-child { break-after: auto; } }`}</style>
      <div className="mb-4 flex flex-wrap items-center gap-3 print:hidden">
        <EdlPrintButton />
        <Link href="/espace-bureau/salle-des-fetes" className="min-h-12 content-center underline">Retour au planning</Link>
        {isKind(passage) ? <Link href={`/espace-bureau/salle-des-fetes/etat-des-lieux/${encodeURIComponent(id)}`} className="min-h-12 content-center underline">Voir entrée et sortie</Link> : null}
      </div>
      {shown.length === 0 ? (
        <p className="rounded-xl border border-border-subtle bg-surface p-5 text-ink-muted">Aucun état des lieux enregistré pour cette réservation.</p>
      ) : (
        shown.map((k) => <EdlSheet key={k} kind={k} passage={edl[k]!} entree={edl.entree} reservation={res} />)
      )}
    </PageShell>
  );
}
