import { NextResponse } from "next/server";
import { handle } from "@/lib/auth/http";
import { makeCsv } from "@/lib/salle-des-fetes/logic";
import { queryFrom, viewer } from "@/lib/salle-des-fetes/api";
import { listReservations } from "@/lib/salle-des-fetes/store";

export const dynamic = "force-dynamic";

/** Mêmes filtres que la liste ; réservé aux niveaux « Détail » et « Écriture ». */
export const GET = handle(async (req) => {
  await viewer("export.csv");
  const items = await listReservations(queryFrom(req), true);
  return new NextResponse(makeCsv(items), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="reservations-salle-des-fetes.csv"',
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
