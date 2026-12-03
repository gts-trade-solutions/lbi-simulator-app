"use client";

import { uploadFile } from "@/lib/client";

const MAX_EDGE = 1920;

/**
 * Shrink a site photo before upload. Phone photos are several megabytes each; a 1920 pixel
 * JPEG is enough for the screen and for a report.
 */
async function shrink(file: File): Promise<File> {
  if (!file.type.startsWith("image/")) throw new Error(`"${file.name}" is not an image.`);
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error(`"${file.name}" cannot be read by this browser. Save it as JPEG or PNG and try again.`);
  }
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const accepted = ["image/jpeg", "image/png", "image/webp"].includes(file.type);
  if (scale === 1 && accepted && file.size < 1_500_000) {
    bitmap.close();
    return file;
  }
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  if (!blob) throw new Error(`"${file.name}" could not be prepared for upload.`);
  return new File([blob], file.name.replace(/\.[^.]*$/, "") + ".jpg", { type: "image/jpeg" });
}

/** Upload a photo and return the id of the stored file. */
export async function uploadPhoto(file: File): Promise<string> {
  return (await uploadFile(await shrink(file))).id;
}

let shareToken: string | null = null;

/** On a view-only page, photos are fetched through the share link instead of the signed-in file route. */
export function setPhotoShare(token: string | null) {
  shareToken = token;
}

export const photoUrl = (id: string) =>
  shareToken ? `/api/share/${encodeURIComponent(shareToken)}/files/${encodeURIComponent(id)}` : `/api/files/${encodeURIComponent(id)}`;
