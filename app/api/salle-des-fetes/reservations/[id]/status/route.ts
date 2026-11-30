import { handle, ok } from "@/lib/auth/http";
import { actorName, readJsonBody, writer } from "@/lib/salle-des-fetes/api";
import { changeStatus } from "@/lib/salle-des-fetes/store";

export const dynamic = "force-dynamic";

/** { status, revision? } */
export const PATCH = handle<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const user = await writer(req, "status");
  const body = (await readJsonBody(req)) as { status?: unknown; revision?: unknown };
  return ok({ reservation: await changeStatus((await params).id, body?.status, actorName(user), body?.revision) });
});
