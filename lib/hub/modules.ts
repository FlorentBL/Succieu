/**
 * Registre des modules du hub /espace-bureau. Un seul fichier : les volets
 * suivants complètent `description` / `path` ici, jamais ailleurs.
 */
export const HUB_MODULES = [
  {
    id: "actus-agenda",
    icon: "news",
    label: "Actualités & agenda",
    path: "/espace-bureau/actualites",
    description: "Saisie des actualités et des rendez-vous de l'agenda.",
  },
  {
    id: "espace-bureau",
    icon: "people",
    label: "Espace Bureau",
    path: "/espace-bureau/bureau",
    description: "Suivi des dossiers du bureau.",
  },
  {
    id: "salle-des-fetes",
    icon: "room",
    label: "Salle des fêtes",
    path: "/espace-bureau/salle-des-fetes",
    description: "Réservations et gestion de la salle des fêtes.",
  },
  {
    id: "documents",
    icon: "documents",
    label: "Documents",
    path: "/espace-bureau/documents",
    description: "Accès au drive des documents partagés.",
  },
] as const;

export type HubModule = (typeof HUB_MODULES)[number];
export type ModuleIcon = HubModule["icon"];
export type ModuleId = (typeof HUB_MODULES)[number]["id"];
export const MODULE_IDS: readonly ModuleId[] = HUB_MODULES.map((m) => m.id);

/**
 * Niveaux de droit, du plus faible au plus fort : none < read < detail < write.
 * « detail » (lecture complète, sans écriture) n'existe que pour les modules de DETAIL_MODULES.
 */
export type AccessLevel = "none" | "read" | "detail" | "write";
export const ACCESS_LEVELS: readonly AccessLevel[] = ["none", "read", "detail", "write"];
export const ACCESS_RANK: Record<AccessLevel, number> = { none: 0, read: 1, detail: 2, write: 3 };
export const DETAIL_MODULES: readonly ModuleId[] = ["salle-des-fetes"];

/** Niveaux acceptés pour un module donné (« detail » seulement pour DETAIL_MODULES). */
export function levelsFor(module: ModuleId): readonly AccessLevel[] {
  return DETAIL_MODULES.includes(module) ? ACCESS_LEVELS : ACCESS_LEVELS.filter((l) => l !== "detail");
}
export type Rights = Record<ModuleId, AccessLevel>;

export function isModuleId(v: unknown): v is ModuleId {
  return typeof v === "string" && (MODULE_IDS as readonly string[]).includes(v);
}

export function noRights(): Rights {
  return Object.fromEntries(MODULE_IDS.map((id) => [id, "none"])) as Rights;
}

export function allWrite(): Rights {
  return Object.fromEntries(MODULE_IDS.map((id) => [id, "write"])) as Rights;
}
