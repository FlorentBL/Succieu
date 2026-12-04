import { assertSameOrigin } from "../auth/origin";
import { readJsonBody } from "../auth/http";
import { requireModule } from "../hub/guards";
import { hasAccess, type HubUser } from "../hub/users";
import { ROUTE_LEVEL, type SalleRoute } from "./access";
import type { Query } from "./logic";

export const MODULE = "salle-des-fetes" as const;

/**
 * Planning : tout droit sur le module suffit. `full` = niveau « detail » ou « write » (toutes les données) ;
 * sinon « Occupation » : objet, dates et salles seulement.
 */
export async function reader(): Promise<{ user: HubUser; full: boolean }> {
  const user = await requireModule(MODULE, ROUTE_LEVEL.list);
  return { user, full: hasAccess(user, MODULE, "detail") };
}

/** Lecture complète (détail d'une réservation, journal, tableau de bord, exports) : « detail » ou « write ». */
export async function viewer(route: Extract<SalleRoute, "get" | "audit" | "dashboard" | "export.csv" | "export.ics" | "edl.get" | "edl.photo.get">): Promise<HubUser> {
  return requireModule(MODULE, ROUTE_LEVEL[route]);
}

export async function writer(req: Request, route: Extract<SalleRoute, "create" | "update" | "cancel" | "status" | "restore" | "edl.save" | "edl.sign" | "edl.reopen" | "edl.photo.add" | "edl.photo.delete">): Promise<HubUser> {
  assertSameOrigin(req);
  return requireModule(MODULE, ROUTE_LEVEL[route], req);
}

export const actorName = (u: HubUser) => u.displayName;

export function queryFrom(req: Request): Query {
  const p = new URL(req.url).searchParams;
  const g = (k: string) => p.get(k) ?? undefined;
  return { month: g("month"), from: g("from"), to: g("to"), q: g("q"), room: g("room"), status: g("status") };
}

export { readJsonBody };
