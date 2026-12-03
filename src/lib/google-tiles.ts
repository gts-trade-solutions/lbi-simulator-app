import type { GoogleTiles } from "@/lib/basemaps";

/**
 * A session for Google satellite tiles, or null when no key is set or Google refuses.
 * Server only: it reads GOOGLE_MAPS_API_KEY.
 */
export async function googleTiles(): Promise<GoogleTiles | null> {
  const key = process.env.GOOGLE_MAPS_API_KEY;
  if (!key) return null;
  try {
    const res = await fetch(`https://tile.googleapis.com/v1/createSession?key=${encodeURIComponent(key)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mapType: "satellite", language: "en-US", region: "IN" }),
    });
    if (!res.ok) {
      console.error("Google createSession failed", res.status, await res.text());
      return null;
    }
    const { session } = (await res.json()) as { session: string };
    return { key, session };
  } catch (err) {
    console.error(err);
    return null;
  }
}
