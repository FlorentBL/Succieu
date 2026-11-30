import { route } from "@/lib/suivi/api";
import { corbeille } from "@/lib/suivi/model";
import { readTout } from "@/lib/suivi/store";

export const dynamic = "force-dynamic";

/** Dossiers supprimés : administrateurs seulement (403 sinon). */
export const GET = route("read", async () => corbeille(await readTout()), { admin: true });
