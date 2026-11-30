import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/components/ui/Card";
import { Section } from "@/components/ui/Section";
import { PageHero } from "@/components/ui/PageHero";

export const metadata: Metadata = {
  title: "Salles communales",
  description:
    "Salle des fêtes de Succieu : capacités, tarifs de location, caution. La salle Bon Accueil est réservée aux associations et ne se loue pas. Pour tout renseignement, adressez-vous à la mairie.",
};

const tarifs = [
  {
    categorie: "Résidents de la commune",
    lignes: [
      ["1 jour", "200 €", "80 €"],
      ["2 jours", "300 €", "120 €"],
      ["Journée supplémentaire", "100 €", "40 €"],
    ],
  },
  {
    categorie: "Non-résidents de la commune",
    lignes: [
      ["1 jour", "500 €", "200 €"],
      ["2 jours", "750 €", "300 €"],
      ["Journée supplémentaire", "250 €", "100 €"],
    ],
  },
  {
    categorie: "Associations de Succieu (à partir de la 3e manifestation festive)",
    lignes: [
      ["1 jour", "100 €", "40 €"],
      ["2 jours", "150 €", "60 €"],
      ["Journée supplémentaire", "50 €", "20 €"],
    ],
  },
];

export default function SallesPage() {
  return (
    <div>
      <PageHero
        title="Salles communales"
        description={<>La salle des fêtes : usages, capacités, tarifs et caution.</>}
      />
      <div className="mx-auto max-w-3xl px-4 pb-12 pt-2 sm:px-6">
        <div className="mt-10 space-y-12 prose-site">
          <Section id="salle-des-fetes" title="Salle des fêtes">
            <p className="text-ink-muted">
              Elle est réservée prioritairement aux activités :
            </p>
            <ul className="text-ink-muted">
              <li>de la municipalité,</li>
              <li>des écoles de la commune,</li>
              <li>
                des associations communales en fonction du calendrier établi
                chaque année,
              </li>
              <li>des particuliers locataires.</li>
            </ul>
            <p className="text-ink-muted">
              <strong className="text-ink">La location s’effectue en mairie.</strong>
            </p>
          </Section>

          <Section id="capacites" title="Capacités maximales">
            <Card>
              <ul className="space-y-3 text-sm text-ink-muted">
                <li>
                  <strong className="text-ink">Grande salle</strong> : 150
                  personnes assises à table, 250 personnes en configuration «
                  conférence ».
                </li>
                <li>
                  <strong className="text-ink">
                    Petite salle (entrée, cuisine, sanitaires)
                  </strong>{" "}
                  : 35 personnes.
                </li>
              </ul>
            </Card>
          </Section>

          <Section id="caution" title="Caution">
            <p className="text-ink-muted">
              Une caution de <strong className="text-ink">500 €</strong> est
              demandée à chaque location.
            </p>
          </Section>

          <Section id="tarifs" title="Tarifs de location">
            <div className="overflow-x-auto rounded-2xl border border-border-subtle">
              <table className="w-full min-w-[30rem] border-collapse text-left text-sm">
                <caption className="p-3 text-left text-sm text-ink-muted">
                  Tarifs de location de la salle des fêtes, selon la durée et
                  la catégorie de locataire.
                </caption>
                <thead className="bg-pre-pale text-ink">
                  <tr>
                    <th scope="col" className="px-3 py-2 font-semibold">
                      Durée
                    </th>
                    <th scope="col" className="px-3 py-2 font-semibold">
                      Ensemble des salles
                    </th>
                    <th scope="col" className="px-3 py-2 font-semibold">
                      Petite salle (entrée, cuisine, sanitaires)
                    </th>
                  </tr>
                </thead>
                {tarifs.map((t) => (
                  <tbody key={t.categorie} className="border-t border-border-subtle">
                    <tr>
                      <th
                        scope="rowgroup"
                        colSpan={3}
                        className="bg-pre-pale/60 px-3 py-2 font-semibold text-ink"
                      >
                        {t.categorie}
                      </th>
                    </tr>
                    {t.lignes.map(([duree, tout, petite]) => (
                      <tr key={duree} className="border-t border-border-subtle text-ink-muted">
                        <th scope="row" className="px-3 py-2 font-medium text-ink">
                          {duree}
                        </th>
                        <td className="px-3 py-2">{tout}</td>
                        <td className="px-3 py-2">{petite}</td>
                      </tr>
                    ))}
                  </tbody>
                ))}
              </table>
            </div>
          </Section>

          <Section id="bon-accueil" title="Salle Bon Accueil">
            <p className="text-ink-muted">
              La salle Bon Accueil est réservée aux associations : elle ne se
              loue pas comme la salle des fêtes. Pour tout renseignement,
              adressez-vous à la mairie (
              <Link href="/contact" className="font-medium text-sage-dark underline">
                page Contact
              </Link>
              ).
            </p>
          </Section>
        </div>
      </div>
    </div>
  );
}
