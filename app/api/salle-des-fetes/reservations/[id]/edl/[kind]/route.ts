import { AppError } from "@/lib/content/errors";
import { handle, ok } from "@/lib/auth/http";
import { actorName, readJsonBody, writer } from "@/lib/salle-des-fetes/api";
import { isKind } from "@/lib/salle-des-fetes/edl";
import { saveEdl } from "@/lib/salle-des-fetes/edl-store";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string; kind: string }> };

/** { revision (0 au premier enregistrement), lines, consignes } : brouillon ou contenu définitif ; efface les signatures. */
export const PUT = handle<Ctx>(async (req, { params }) => {
  const user = await writer(req, "edl.save");
  const { id, kind } = await params;
  if (!isKind(kind)) throw new AppError("not_found", "Passage inconnu.");
  return ok({ passage: await saveEdl(id, kind, await readJsonBody(req), actorName(user)) });
});
