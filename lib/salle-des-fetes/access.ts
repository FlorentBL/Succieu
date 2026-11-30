import type { AccessLevel } from "../hub/modules";

/**
 * Niveau minimal exigé par chaque route du module salle-des-fetes (source unique, testée).
 * read = Occupation ; detail = lecture complète du bureau ; write = écriture.
 */
export const ROUTE_LEVEL = {
  list: "read",
  get: "detail",
  audit: "detail",
  dashboard: "detail",
  "export.csv": "detail",
  "export.ics": "detail",
  create: "write",
  update: "write",
  cancel: "write",
  status: "write",
  restore: "write",
} as const satisfies Record<string, Exclude<AccessLevel, "none">>;

export type SalleRoute = keyof typeof ROUTE_LEVEL;
