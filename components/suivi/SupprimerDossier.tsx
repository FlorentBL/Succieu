"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Notice } from "@/components/bureau/fields";
import { envoyer, messageErreur } from "./api";
import { btnGhost, btnPrimary } from "./ui";

/** Suppression réversible d'un dossier : discrète, au bas de la fiche, avec confirmation explicite. */
export function SupprimerDossier({ id, titre }: { id: string; titre: string }) {
  const router = useRouter();
  const [confirmer, setConfirmer] = useState(false);
  const [erreur, setErreur] = useState("");
  const [occupe, setOccupe] = useState(false);

  async function supprimer() {
    setOccupe(true);
    setErreur("");
    try {
      await envoyer(`/dossiers/${id}/supprimer`, {});
      router.push("/espace-bureau/bureau");
      router.refresh();
    } catch (e) {
      setErreur(messageErreur(e));
      setOccupe(false);
    }
  }

  return (
    <section aria-label="Supprimer le dossier" className="mt-10 border-t border-border-subtle pt-4 print:hidden">
      <div aria-live="polite">{erreur ? <Notice tone="error">{erreur}</Notice> : null}</div>
      {confirmer ? (
        <div className="rounded-xl border border-colza bg-colza-pale p-4" role="alertdialog" aria-labelledby="suppr-titre">
          <p id="suppr-titre" className="font-semibold">Supprimer le dossier « {titre} » ?</p>
          <p className="mt-1">Le dossier sera retiré de toutes les listes. Seul un administrateur pourra le restaurer.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={btnPrimary} disabled={occupe} onClick={supprimer}>Oui, supprimer ce dossier</button>
            <button type="button" className={btnGhost} disabled={occupe} onClick={() => setConfirmer(false)}>Non, annuler</button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setConfirmer(true)} className="min-h-11 text-[0.95rem] text-ink-muted underline hover:text-ink">
          Supprimer ce dossier
        </button>
      )}
    </section>
  );
}
