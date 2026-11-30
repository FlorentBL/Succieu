import { redirect } from "next/navigation";
import { RestaurerDossier } from "@/components/suivi/RestaurerDossier";
import { requireModulePage } from "@/lib/hub/page-guards";
import { dateHeure } from "@/lib/suivi/affichage";
import { corbeille } from "@/lib/suivi/model";
import { readTout } from "@/lib/suivi/store";

export const dynamic = "force-dynamic";

/** Corbeille : réservée aux administrateurs (les autres reviennent à la liste ; l'API répond 403). */
export default async function Corbeille() {
  const { user } = await requireModulePage("espace-bureau");
  if (user.role !== "admin") redirect("/espace-bureau/bureau");
  const supprimes = corbeille(await readTout());
  return (
    <>
      <h2 className="text-2xl font-bold">Corbeille</h2>
      <p className="mb-4 mt-1 text-ink-muted">Dossiers supprimés. « Restaurer » les remet dans les listes.</p>
      {supprimes.length === 0 ? (
        <p className="rounded-xl border border-border-subtle bg-surface p-5 text-ink-muted">La corbeille est vide.</p>
      ) : (
        <ul className="grid gap-3">
          {supprimes.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-subtle bg-surface p-4">
              <div>
                <p className="font-semibold">{d.titre}</p>
                <p className="text-sm text-ink-muted">Supprimé le {d.supprimeLe ? dateHeure(d.supprimeLe) : ""} par {d.supprimePar ?? "?"}</p>
              </div>
              <RestaurerDossier id={d.id} titre={d.titre} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
