import { handle, ok } from "@/lib/auth/http";
import { viewer } from "@/lib/salle-des-fetes/api";
import { getDashboard } from "@/lib/salle-des-fetes/store";

export const dynamic = "force-dynamic";

export const GET = handle(async () => {
  await viewer("dashboard");
  return ok(await getDashboard(true));
});
