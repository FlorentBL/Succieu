import { handle, ok } from "@/lib/auth/http";
import { actorName, readJsonBody, viewer, writer } from "@/lib/salle-des-fetes/api";
import { cancelReservation, getReservation, updateReservation } from "@/lib/salle-des-fetes/store";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export const GET = handle<Ctx>(async (_req, { params }) => {
  await viewer("get");
  return ok({ reservation: await getReservation((await params).id, true) });
});

export const PUT = handle<Ctx>(async (req, { params }) => {
  const user = await writer(req, "update");
  return ok({ reservation: await updateReservation((await params).id, await readJsonBody(req), actorName(user)) });
});

/** Annulation réversible (la réservation reste dans le journal et peut être restaurée). */
export const DELETE = handle<Ctx>(async (req, { params }) => {
  const user = await writer(req, "cancel");
  return ok({ reservation: await cancelReservation((await params).id, actorName(user)) });
});
