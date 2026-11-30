"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Notice } from "@/components/bureau/fields";
import { envoyer, messageErreur } from "./api";
import { btnGhost } from "./ui";

export function RestaurerDossier({ id, titre }: { id: string; titre: string }) {
  const router = useRouter();
  const [erreur, setErreur] = useState("");
  const [occupe, setOccupe] = useState(false);

  async function restaurer() {
    setOccupe(true);
    setErreur("");
    try {
      await envoyer(`/dossiers/${id}/restaurer`, {});
      router.refresh();
    } catch (e) {
      setErreur(messageErreur(e));
      setOccupe(false);
    }
  }

  return (
    <div>
      {erreur ? <Notice tone="error">{erreur}</Notice> : null}
      <button type="button" className={btnGhost} disabled={occupe} onClick={restaurer} aria-label={`Restaurer le dossier ${titre}`}>Restaurer</button>
    </div>
  );
}
