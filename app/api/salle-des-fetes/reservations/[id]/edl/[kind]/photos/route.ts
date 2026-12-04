import { AppError } from "@/lib/content/errors";
import { MAX_IMAGE_BYTES } from "@/lib/content/images";
import { handle, ok } from "@/lib/auth/http";
import { actorName, writer } from "@/lib/salle-des-fetes/api";
import { isKind } from "@/lib/salle-des-fetes/edl";
import { addPhoto } from "@/lib/salle-des-fetes/edl-store";

export const dynamic = "force-dynamic";

/** multipart/form-data : champ « file » (image), « legend » facultatif. */
export const POST = handle<{ params: Promise<{ id: string; kind: string }> }>(async (req, { params }) => {
  const user = await writer(req, "edl.photo.add");
  const { id, kind } = await params;
  if (!isKind(kind)) throw new AppError("not_found", "Passage inconnu.");
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_IMAGE_BYTES + 64 * 1024) throw new AppError("payload_too_large", "Image trop lourde (40 Mo maximum).");
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new AppError("validation_failed", "Formulaire multipart attendu.");
  }
  const file = form.get("file");
  if (!(file instanceof File)) throw new AppError("validation_failed", "Photo requise.", { fields: { file: "Photo requise." } });
  return ok({ passage: await addPhoto(id, kind, Buffer.from(await file.arrayBuffer()), form.get("legend"), actorName(user)) }, { status: 201 });
});
