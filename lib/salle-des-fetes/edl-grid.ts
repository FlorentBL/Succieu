/**
 * Grille de l'état des lieux de la salle des fêtes (fiche papier de la mairie), source unique.
 * Sans dépendance serveur : importable côté client. Les clés sont STABLES (elles sont stockées) :
 * ne jamais les renommer, seulement en ajouter. Les libellés reproduisent la fiche à l'identique.
 */

export const EDL_TITLE = "ÉTAT DES LIEUX — SALLE DES FÊTES";
export const EDL_COPIES_NOTE = "État des lieux fait en 2 exemplaires : un pour la commune, le second remis au locataire";

export const EDL_KINDS = ["entree", "sortie"] as const;
export type EdlKind = (typeof EDL_KINDS)[number];
export const EDL_KIND_LABEL: Record<EdlKind, string> = { entree: "Entrée (remise des clés)", sortie: "Sortie (retour)" };

export const EDL_SECTIONS = [
  {
    key: "salle",
    label: "Salle",
    lines: [
      { key: "sols", label: "Sols" },
      { key: "murs", label: "Murs" },
      { key: "plafonds", label: "Plafonds" },
    ],
  },
  {
    key: "entree",
    label: "Entrée",
    lines: [
      { key: "etat", label: "État de l'entrée" },
      { key: "evier", label: "Évier" },
      { key: "bar", label: "Bar" },
      { key: "porte-manteaux", label: "Porte-manteaux" },
    ],
  },
  {
    key: "cuisine",
    label: "Cuisine",
    lines: [
      { key: "sols", label: "Sols" },
      { key: "murs", label: "Murs" },
      { key: "plafonds", label: "Plafonds" },
      { key: "meubles", label: "Meubles" },
      { key: "piano", label: "Piano/cuisinière" },
      { key: "evier", label: "Évier" },
      { key: "four", label: "Four" },
      { key: "lave-vaisselle", label: "Lave-vaisselle" },
      { key: "refrigerateurs", label: "Réfrigérateurs / congélateur" },
    ],
  },
  {
    key: "sanitaire",
    label: "Sanitaire",
    lines: [{ key: "etat", label: "État des sanitaires" }],
  },
  {
    key: "local-technique",
    label: "Local technique",
    lines: [
      { key: "sols", label: "Sols" },
      { key: "murs", label: "Murs" },
      { key: "plafonds", label: "Plafonds" },
      { key: "urinoirs", label: "Urinoirs homme" },
      { key: "wc-femme", label: "WC femme" },
    ],
  },
] as const;

export const EDL_CONSIGNES = [
  { key: "lumieres", label: "Lumières éteintes" },
  { key: "extincteurs", label: "6 extincteurs plombés", warning: "ATTENTION : à ne pas les déplomber" },
  { key: "refrigerateurs", label: "Réfrigérateurs / congélateur débranchés" },
  { key: "portes", label: "Portes toutes fermées et verrouillées" },
  { key: "hublots", label: "Hublots de secours extérieurs éteints" },
  { key: "securite-electricite", label: "Bouton de sécurité électricité de secours activé" },
  { key: "tables-chaises", label: "Tables et chaises rangées selon les consignes" },
  { key: "clefs", label: "Trousseau de clefs à rendre" },
] as const;

export const PROPRETE = ["bonne", "mauvaise"] as const;
export type Proprete = (typeof PROPRETE)[number];
export const PROPRETE_LABEL: Record<Proprete, string> = { bonne: "Bonne", mauvaise: "Mauvaise" };

/** Identifiant stable d'une ligne : « <rubrique>.<ligne> » (ex. « cuisine.sols »). */
export const lineId = (section: string, line: string) => `${section}.${line}`;

export const EDL_LINE_IDS: readonly string[] = EDL_SECTIONS.flatMap((s) => s.lines.map((l) => lineId(s.key, l.key)));
export const EDL_CONSIGNE_IDS: readonly string[] = EDL_CONSIGNES.map((c) => c.key);

export const EDL_LIMITS = {
  observations: 500,
  photos: 12,
  signatureBytes: 150_000,
  signatureMaxSide: 1600,
  nameMin: 2,
  nameMax: 80,
  reasonMin: 5,
  reasonMax: 300,
  legend: 120,
} as const;
