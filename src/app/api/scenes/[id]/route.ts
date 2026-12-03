import { notFound, parseBody, route, type Ctx } from "@/lib/api";
import { db } from "@/lib/db";
import { sceneUpdateInput } from "@/lib/schemas";

export const GET = route(async (_req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  const scene = await db.scene.findUnique({
    where: { id },
    include: { project: { select: { id: true, name: true } } },
  });
  if (!scene) throw notFound("Location");
  return scene;
});

export const PUT = route(async (request: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  const data = await parseBody(request, sceneUpdateInput);
  return db.scene.update({ where: { id }, data });
});

export const DELETE = route(async (_req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  await db.scene.delete({ where: { id } });
  return { ok: true };
});
