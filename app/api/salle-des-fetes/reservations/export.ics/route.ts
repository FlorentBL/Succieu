import { NextResponse } from "next/server";
import { handle } from "@/lib/auth/http";
import { makeICalendar } from "@/lib/salle-des-fetes/logic";
import { queryFrom, viewer } from "@/lib/salle-des-fetes/api";
import { listReservations } from "@/lib/salle-des-fetes/store";

export const dynamic = "force-dynamic";

/** Mêmes filtres que la liste ; réservé aux niveaux « Détail » et « Écriture ». */
export const GET = handle(async (req) => {
  await viewer("export.ics");
  const items = await listReservations(queryFrom(req), true);
  return new NextResponse(makeICalendar(items), {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'attachment; filename="reservations-salle-des-fetes.ics"',
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
