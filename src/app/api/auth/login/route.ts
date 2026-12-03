import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { HttpError, parseBody, route } from "@/lib/api";
import { createSessionToken, SESSION_COOKIE, SESSION_MAX_AGE } from "@/lib/auth";

const digest = (v: string) => createHash("sha256").update(v).digest();

export const POST = route(async (request: Request) => {
  const { password } = await parseBody(request, z.object({ password: z.string().max(200) }));
  const expected = process.env.APP_PASSWORD;
  if (!expected) throw new HttpError(500, "APP_PASSWORD is not set on the server");
  if (!timingSafeEqual(digest(password), digest(expected))) throw new HttpError(401, "Wrong password");

  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, await createSessionToken(), {
    httpOnly: true,
    sameSite: "lax",
    // Set INSECURE_COOKIES=1 only when serving over plain http (for example a first test by IP address).
    secure: process.env.NODE_ENV === "production" && process.env.INSECURE_COOKIES !== "1",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
  return res;
});
