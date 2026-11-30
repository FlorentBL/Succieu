import { route } from "@/lib/suivi/api";
import { supprimerDossier } from "@/lib/suivi/model";
import { mutate } from "@/lib/suivi/store";

export const dynamic = "force-dynamic";

/** Suppression réversible (corbeille) : droit d'écriture + même origine ; seul un administrateur restaure. */
export const POST = route<{ id: string }>("write", async (_req, { acteur, ip }, { id }) =>
  mutate(
    acteur,
    (data) => {
      const d = supprimerDossier(data, id, acteur);
      return { result: { id: d.id, supprimeLe: d.supprimeLe }, audit: [{ action: "dossier_supprime", cible: id, detail: d.titre }] };
    },
    ip,
  ),
);
