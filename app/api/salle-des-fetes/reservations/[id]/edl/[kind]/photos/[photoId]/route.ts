import { NextResponse } from "next/server";
import { AppError } from "@/lib/content/errors";
import { handle, ok } from "@/lib/auth/http";
import { actorName, viewer, writer } from "@/lib/salle-des-fetes/api";
import { isKind } from "@/lib/salle-des-fetes/edl";
import { deletePhoto, readPhoto } from "@/lib/salle-des-fetes/edl-store";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string; kind: string; photoId: string }> };

/** Photo servie uniquement ici (jamais sous public/) : « detail » ou « write ». */
export const GET = handle<Ctx>(async (_req, { params }) => {
  await viewer("edl.photo.get");
  const { id, kind, photoId } = await params;
  if (!isKind(kind)) throw new AppError("not_found", "Passage inconnu.");
  const data = await readPhoto(id, kind, photoId);
  return new NextResponse(new Uint8Array(data), {
    headers: {
      "Content-Type": "image/webp",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": "inline",
    },
  });
});

export const DELETE = handle<Ctx>(async (req, { params }) => {
  const user = await writer(req, "edl.photo.delete");
  const { id, kind, photoId } = await params;
  if (!isKind(kind)) throw new AppError("not_found", "Passage inconnu.");
  return ok({ passage: await deletePhoto(id, kind, photoId, actorName(user)) });
});
