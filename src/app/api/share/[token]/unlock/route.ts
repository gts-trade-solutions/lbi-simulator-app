import { NextResponse } from "next/server";
import { z } from "zod";
import { parseBody, route } from "@/lib/api";
import { checkPin, createUnlock, findLink, UNLOCK_MAX_AGE, unlockCookie } from "@/lib/share-server";

type Ctx = { params: Promise<{ token: string }> };

/** Check the PIN of a view-only link and remember it in this browser for a few hours. */
export const POST = route(async (request: Request, ctx: Ctx) => {
  const { token } = await ctx.params;
  const { pin } = await parseBody(request, z.object({ pin: z.string().max(20) }));
  const link = await findLink(token);
  const res = NextResponse.json({ ok: true });
  if (!link.pinHash) return res;
  checkPin(token, pin, link.pinHash);
  res.cookies.set(unlockCookie(token), await createUnlock(token, link.pinHash), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production" && process.env.INSECURE_COOKIES !== "1",
    path: "/",
    maxAge: UNLOCK_MAX_AGE,
  });
  return res;
});
