/**
 * Loader for Esri World Imagery tiles.
 *
 * Esri has imagery down to a different zoom level in each area. Past that level it answers with
 * a grey "Map data not yet available" picture instead of an error, so the map would show that
 * picture. This loader recognises the picture and builds the tile from the deepest level that
 * does have imagery, enlarged to fit.
 */
const BASE = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile";

/** Size and FNV-1a hash of Esri's placeholder picture. */
const PLACEHOLDER_BYTES = 2521;
const PLACEHOLDER_HASH = 2463699343;

/** How many levels above the requested tile to look for imagery. */
const MAX_LEVELS_UP = 7;

export const ESRI_PROTOCOL = "esri-imagery";

function isPlaceholder(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength !== PLACEHOLDER_BYTES) return false;
  let hash = 0x811c9dc5;
  for (const byte of new Uint8Array(buffer)) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash === PLACEHOLDER_HASH;
}

const key = (z: number, x: number, y: number) => `${z}/${x}/${y}`;

/** Tiles known to have no imagery. Everything below such a tile has none either. */
const empty = new Set<string>();
/** Recently loaded tiles that are being enlarged, so neighbours do not download them again. */
const parents = new Map<string, Promise<ArrayBuffer | null>>();

async function download(z: number, x: number, y: number, signal?: AbortSignal): Promise<ArrayBuffer | null> {
  const res = await fetch(`${BASE}/${z}/${y}/${x}`, { signal });
  if (!res.ok) throw new Error(`Imagery request failed (${res.status})`);
  const buffer = await res.arrayBuffer();
  if (isPlaceholder(buffer)) {
    empty.add(key(z, x, y));
    return null;
  }
  return buffer;
}

function parent(z: number, x: number, y: number): Promise<ArrayBuffer | null> {
  const k = key(z, x, y);
  let pending = parents.get(k);
  if (!pending) {
    // Not tied to one request's abort signal: several tiles wait for the same parent.
    pending = download(z, x, y).catch((err) => {
      parents.delete(k);
      throw err;
    });
    parents.set(k, pending);
    if (parents.size > 96) parents.delete(parents.keys().next().value as string);
  }
  return pending;
}

/** The picture for one tile: the tile itself, or the matching part of an ancestor, enlarged. */
export async function loadEsriTile(z: number, x: number, y: number, signal?: AbortSignal): Promise<ArrayBuffer | ImageBitmap> {
  // Skip levels already known to be empty here.
  let up = 0;
  for (let k = 0; k <= MAX_LEVELS_UP && k <= z; k++) {
    if (empty.has(key(z - k, x >> k, y >> k))) up = k + 1;
  }
  for (; up <= MAX_LEVELS_UP && up <= z; up++) {
    const pz = z - up;
    const px = x >> up;
    const py = y >> up;
    const buffer = up === 0 ? await download(pz, px, py, signal) : await parent(pz, px, py);
    if (!buffer) continue;
    if (up === 0) return buffer;
    const size = 256 / 2 ** up;
    return createImageBitmap(new Blob([buffer]), (x - (px << up)) * size, (y - (py << up)) * size, size, size, {
      resizeWidth: 256,
      resizeHeight: 256,
      resizeQuality: "high",
    });
  }
  throw new Error("No imagery here");
}

/** Handler for MapLibre's addProtocol: URLs look like esri-imagery://z/x/y. */
export async function esriProtocol(request: { url: string }, abort: AbortController): Promise<{ data: ArrayBuffer | ImageBitmap }> {
  const m = request.url.match(/(\d+)\/(\d+)\/(\d+)$/);
  if (!m) throw new Error(`Bad imagery address: ${request.url}`);
  return { data: await loadEsriTile(Number(m[1]), Number(m[2]), Number(m[3]), abort.signal) };
}
