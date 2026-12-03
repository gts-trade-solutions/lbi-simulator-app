import { notFound, parseBody, route, type Ctx } from "@/lib/api";
import { db } from "@/lib/db";
import { shareUpdateInput } from "@/lib/share";
import { hashPin, newToken, toInfo } from "@/lib/share-server";

/** The view-only link of a scene, for the signed-in user. Null when the scene is not shared. */
export const GET = route(async (_req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  const link = await db.shareLink.findUnique({ where: { sceneId: id } });
  return { share: link ? toInfo(link) : null };
});

/** Create the link, or change its options, PIN or address. */
export const PUT = route(async (request: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  const input = await parseBody(request, shareUpdateInput);
  if (!(await db.scene.findUnique({ where: { id }, select: { id: true } }))) throw notFound("Location");

  const expiresAt = input.options.expiresInDays ? new Date(Date.now() + input.options.expiresInDays * 86_400_000) : null;
  const pinHash = input.pin === undefined ? undefined : input.pin === null ? null : hashPin(input.pin);
  const link = await db.shareLink.upsert({
    where: { sceneId: id },
    create: { sceneId: id, token: newToken(), options: input.options, expiresAt, pinHash: pinHash ?? null },
    update: {
      options: input.options,
      expiresAt,
      ...(pinHash !== undefined ? { pinHash } : {}),
      ...(input.newLink ? { token: newToken() } : {}),
    },
  });
  return { share: toInfo(link) };
});

/** Stop sharing: the link stops working at once. */
export const DELETE = route(async (_req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  await db.shareLink.deleteMany({ where: { sceneId: id } });
  return { share: null };
});
