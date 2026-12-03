import { notFound, route } from "@/lib/api";
import { db } from "@/lib/db";
import { openLink, readOptions } from "@/lib/share-server";
import { sceneDataSchema } from "@/lib/sim/types";
import { getFile } from "@/lib/storage";

type Ctx = { params: Promise<{ token: string; fileId: string }> };

/** A photo of the shared scene. Only photos attached to that scene's obstacles and shown pins are served. */
export const GET = route(async (request: Request, ctx: Ctx) => {
  const { token, fileId } = await ctx.params;
  const link = await openLink(request, token);
  const options = readOptions(link.options);
  const scene = await db.scene.findUnique({ where: { id: link.sceneId }, select: { data: true } });
  const parsed = sceneDataSchema.safeParse(scene?.data);
  if (!parsed.success) throw notFound("File");
  const allowed = new Set([
    ...parsed.data.obstacles.flatMap((o) => o.photos),
    ...(options.hazards ? parsed.data.hazards.flatMap((h) => h.photos) : []),
  ]);
  if (!allowed.has(fileId)) throw notFound("File");

  const file = await db.storedFile.findUnique({ where: { id: fileId } });
  if (!file || !file.mime.startsWith("image/")) throw notFound("File");
  const bytes = await getFile(file.key);
  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": file.mime,
      "Content-Disposition": "inline",
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
