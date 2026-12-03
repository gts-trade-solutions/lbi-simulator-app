import { notFound, parseBody, route, type Ctx } from "@/lib/api";
import { db } from "@/lib/db";
import { projectInput } from "@/lib/schemas";

export const GET = route(async (_req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  const project = await db.project.findUnique({
    where: { id },
    include: {
      scenes: {
        orderBy: { createdAt: "asc" },
        select: { id: true, name: true, updatedAt: true, vehicle: { select: { id: true, name: true } } },
      },
    },
  });
  if (!project) throw notFound("Project");
  return project;
});

export const PUT = route(async (request: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  const data = await parseBody(request, projectInput);
  return db.project.update({ where: { id }, data });
});

export const DELETE = route(async (_req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  await db.project.delete({ where: { id } });
  return { ok: true };
});
