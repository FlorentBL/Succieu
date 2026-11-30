import { route } from "@/lib/suivi/api";
import { restaurerDossier } from "@/lib/suivi/model";
import { mutate } from "@/lib/suivi/store";

export const dynamic = "force-dynamic";

/** Restauration depuis la corbeille : administrateurs seulement (403 sinon). */
export const POST = route<{ id: string }>(
  "write",
  async (_req, { acteur, ip }, { id }) =>
    mutate(
      acteur,
      (data) => {
        const d = restaurerDossier(data, id, acteur);
        return { result: d, audit: [{ action: "dossier_restaure", cible: id, detail: d.titre }] };
      },
      ip,
    ),
  { admin: true },
);
