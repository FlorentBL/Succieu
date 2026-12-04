import { handle, ok } from "@/lib/auth/http";
import { viewer } from "@/lib/salle-des-fetes/api";
import { getEdl } from "@/lib/salle-des-fetes/edl-store";

export const dynamic = "force-dynamic";

/** État des lieux complet de la réservation (entrée, sortie, signatures, photos) : « detail » ou « write ». */
export const GET = handle<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  await viewer("edl.get");
  return ok({ edl: await getEdl((await params).id) });
});
