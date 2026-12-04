import { AppError } from "@/lib/content/errors";
import { handle, ok } from "@/lib/auth/http";
import { actorName, readJsonBody, writer } from "@/lib/salle-des-fetes/api";
import { isKind } from "@/lib/salle-des-fetes/edl";
import { signEdl } from "@/lib/salle-des-fetes/edl-store";

export const dynamic = "force-dynamic";

/** { role: "locataire" | "commune", name, png (PNG base64), revision } */
export const POST = handle<{ params: Promise<{ id: string; kind: string }> }>(async (req, { params }) => {
  const user = await writer(req, "edl.sign");
  const { id, kind } = await params;
  if (!isKind(kind)) throw new AppError("not_found", "Passage inconnu.");
  return ok({ passage: await signEdl(id, kind, await readJsonBody(req), actorName(user)) }, { status: 201 });
});
