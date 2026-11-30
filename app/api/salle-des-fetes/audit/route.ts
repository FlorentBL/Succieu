import { handle, ok } from "@/lib/auth/http";
import { viewer } from "@/lib/salle-des-fetes/api";
import { listAudit } from "@/lib/salle-des-fetes/store";

export const dynamic = "force-dynamic";

/** Journal réservé aux niveaux « Détail » et « Écriture ». ?reservationId=&limit= */
export const GET = handle(async (req) => {
  await viewer("audit");
  const p = new URL(req.url).searchParams;
  return ok({ events: await listAudit({ reservationId: p.get("reservationId") || undefined, limit: Number(p.get("limit")) }) });
});
