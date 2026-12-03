/**
 * Each scene has a local grid in metres: x east, y north, (0, 0) at the scene origin.
 * Over the few hundred metres of a scene a flat grid is accurate to well under a centimetre.
 */
export interface LngLat {
  lng: number;
  lat: number;
}

const EARTH_RADIUS = 6378137;
const DEG = Math.PI / 180;

export function toLocal(origin: LngLat, lng: number, lat: number): [number, number] {
  const x = (lng - origin.lng) * DEG * EARTH_RADIUS * Math.cos(origin.lat * DEG);
  const y = (lat - origin.lat) * DEG * EARTH_RADIUS;
  return [x, y];
}

export function toLngLat(origin: LngLat, x: number, y: number): [number, number] {
  const lng = origin.lng + x / (EARTH_RADIUS * Math.cos(origin.lat * DEG)) / DEG;
  const lat = origin.lat + y / EARTH_RADIUS / DEG;
  return [lng, lat];
}

/** Accepts "12.9716, 77.5946" style input. Returns null if the text is not a coordinate pair. */
export function parseLatLng(text: string): LngLat | null {
  const m = text.trim().match(/^(-?\d{1,2}(?:\.\d+)?)\s*[, ]\s*(-?\d{1,3}(?:\.\d+)?)$/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}
