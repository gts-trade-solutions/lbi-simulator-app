import { notFound, route, type Ctx } from "@/lib/api";
import { db } from "@/lib/db";
import { getFile } from "@/lib/storage";

export const GET = route(async (_req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  const file = await db.storedFile.findUnique({ where: { id } });
  if (!file) throw notFound("File");
  const bytes = await getFile(file.key);
  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": file.mime,
      "Content-Disposition": `inline; filename="${encodeURIComponent(file.name)}"`,
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
