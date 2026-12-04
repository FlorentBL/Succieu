"use client";

import { Button } from "@/components/bureau/fields";

export function EdlPrintButton() {
  return <Button type="button" onClick={() => window.print()}>Imprimer / PDF</Button>;
}
