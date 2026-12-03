import { randomUUID } from "node:crypto";
import { HttpError, route } from "@/lib/api";
import { db } from "@/lib/db";
import { putFile } from "@/lib/storage";

const MAX_BYTES = 25 * 1024 * 1024;
const ALLOWED = new Map([
  ["application/pdf", "pdf"],
  ["image/png", "png"],
  ["image/jpeg", "jpg"],
  ["image/webp", "webp"],
]);

export const POST = route(async (request: Request) => {
  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw new HttpError(400, "No file was sent");
  if (file.size > MAX_BYTES) throw new HttpError(413, "File is larger than 25 MB");
  const ext = ALLOWED.get(file.type);
  if (!ext) throw new HttpError(415, "Only PDF, PNG, JPEG and WebP files are accepted");

  const key = `uploads/${new Date().toISOString().slice(0, 7)}/${randomUUID()}.${ext}`;
  await putFile(key, Buffer.from(await file.arrayBuffer()), file.type);
  return db.storedFile.create({
    data: { key, name: file.name.slice(0, 200), mime: file.type, size: file.size },
    select: { id: true, name: true, mime: true, size: true },
  });
});
