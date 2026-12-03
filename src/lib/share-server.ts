import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { HttpError } from "@/lib/api";
import { db } from "@/lib/db";
import { shareOptionsSchema, type ShareInfo, type ShareOptions } from "@/lib/share";

/** How long a correct PIN keeps a link open in one browser. */
const UNLOCK_HOURS = 12;
export const UNLOCK_MAX_AGE = UNLOCK_HOURS * 60 * 60;

export const newToken = () => randomBytes(24).toString("base64url");

export const readOptions = (raw: unknown): ShareOptions => {
  const parsed = shareOptionsSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : shareOptionsSchema.parse({});
};

export function hashPin(pin: string): string {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${scryptSync(pin, salt, 32).toString("hex")}`;
}

function pinMatches(pin: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const expected = Buffer.from(hash, "hex");
  const actual = scryptSync(pin, Buffer.from(salt, "hex"), expected.length);
  return timingSafeEqual(actual, expected);
}

export function toInfo(link: { token: string; options: unknown; pinHash: string | null; expiresAt: Date | null }): ShareInfo {
  return { token: link.token, options: readOptions(link.options), hasPin: Boolean(link.pinHash), expiresAt: link.expiresAt?.toISOString() ?? null };
}

/** The link for a token, or a 404 that does not say whether it never existed, was stopped or has expired. */
export async function findLink(token: string) {
  const link = token.length >= 20 && token.length <= 64 ? await db.shareLink.findUnique({ where: { token } }) : null;
  if (!link || (link.expiresAt && link.expiresAt.getTime() < Date.now())) {
    throw new HttpError(404, "This link is not available. It may have been stopped or have expired.");
  }
  return link;
}

/* ------------------------------------------------------------------- PIN */

function secret(): Uint8Array {
  const value = process.env.AUTH_SECRET;
  if (!value || value.length < 32) throw new Error("AUTH_SECRET must be set to at least 32 characters");
  return new TextEncoder().encode(value);
}

export const unlockCookie = (token: string) => `lbi_share_${token.slice(0, 12).replace(/[^A-Za-z0-9]/g, "x")}`;

export async function createUnlock(token: string, pinHash: string): Promise<string> {
  // Tied to the PIN in force, so changing or removing the PIN ends earlier unlocks.
  return new SignJWT({ t: token, p: pinHash.slice(0, 16) })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${UNLOCK_HOURS}h`)
    .sign(secret());
}

async function isUnlocked(cookie: string | undefined, token: string, pinHash: string): Promise<boolean> {
  if (!cookie) return false;
  try {
    const { payload } = await jwtVerify(cookie, secret(), { algorithms: ["HS256"] });
    return payload.t === token && payload.p === pinHash.slice(0, 16);
  } catch {
    return false;
  }
}

/** Value of one cookie from a request's Cookie header. */
function cookieValue(request: Request, name: string): string | undefined {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return undefined;
}

/** The link for a request, after checking its PIN if it has one. Throws 401 with "PIN required". */
export async function openLink(request: Request, token: string) {
  const link = await findLink(token);
  if (link.pinHash && !(await isUnlocked(cookieValue(request, unlockCookie(token)), token, link.pinHash))) {
    throw new HttpError(401, "PIN required");
  }
  return link;
}

/** Wrong PIN attempts per link, kept in memory: enough to stop guessing through the page. */
const attempts = new Map<string, { count: number; until: number }>();
const MAX_ATTEMPTS = 5;
const LOCK_MINUTES = 10;

export function checkPin(token: string, pin: string, pinHash: string) {
  const now = Date.now();
  const entry = attempts.get(token);
  if (entry && entry.until < now) attempts.delete(token);
  const current = attempts.get(token);
  if (current && current.count >= MAX_ATTEMPTS) {
    throw new HttpError(429, `Too many wrong attempts. Try again in ${Math.ceil((current.until - now) / 60000)} minutes.`);
  }
  if (pinMatches(pin, pinHash)) {
    attempts.delete(token);
    return;
  }
  attempts.set(token, { count: (current?.count ?? 0) + 1, until: now + LOCK_MINUTES * 60000 });
  throw new HttpError(403, "Wrong PIN");
}
