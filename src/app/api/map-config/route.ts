import { route } from "@/lib/api";
import { googleTiles } from "@/lib/google-tiles";

/**
 * Tells the browser which optional map sources are available.
 * For Google satellite tiles a session token is created with the Map Tiles API.
 */
export const GET = route(async () => ({ google: await googleTiles() }));
