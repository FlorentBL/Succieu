import { AppError } from "@/lib/content/errors";
import { handle, ok } from "@/lib/auth/http";
import { actorName, readJsonBody, writer } from "@/lib/salle-des-fetes/api";
import { isKind } from "@/lib/salle-des-fetes/edl";
import { reopenEdl } from "@/lib/salle-des-fetes/edl-store";

export const dynamic = "force-dynamic";

/** { confirm: true, reason, revision? } : rouvre un passage signé (signatures effacées, journalisé). */
export const POST = handle<{ params: Promise<{ id: string; kind: string }> }>(async (req, { params }) => {
  const user = await writer(req, "edl.reopen");
  const { id, kind } = await params;
  if (!isKind(kind)) throw new AppError("not_found", "Passage inconnu.");
  return ok({ passage: await reopenEdl(id, kind, await readJsonBody(req), actorName(user)) });
});
