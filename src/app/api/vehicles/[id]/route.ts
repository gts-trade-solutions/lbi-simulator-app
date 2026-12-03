import { notFound, parseBody, route, type Ctx } from "@/lib/api";
import { db } from "@/lib/db";
import { vehicleInput } from "@/lib/schemas";

export const GET = route(async (_req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  const vehicle = await db.vehicle.findUnique({ where: { id } });
  if (!vehicle) throw notFound("Vehicle");
  return vehicle;
});

export const PUT = route(async (request: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  const data = await parseBody(request, vehicleInput);
  return db.vehicle.update({ where: { id }, data });
});

export const DELETE = route(async (_req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  await db.vehicle.delete({ where: { id } });
  return { ok: true };
});
