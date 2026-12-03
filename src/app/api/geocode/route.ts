import { HttpError, route } from "@/lib/api";

/** Place search through the OpenStreetMap Nominatim service. */
export const GET = route(async (request: Request) => {
  const q = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if (q.length < 3) return [];
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("q", q.slice(0, 200));
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("limit", "6");
  url.searchParams.set("countrycodes", "in");
  const res = await fetch(url, {
    headers: { "User-Agent": "route-survey-simulation/1.0", "Accept-Language": "en" },
  });
  if (!res.ok) throw new HttpError(502, "Place search is unavailable right now");
  const rows = (await res.json()) as { display_name: string; lat: string; lon: string }[];
  return rows.map((r) => ({ name: r.display_name, lat: Number(r.lat), lng: Number(r.lon) }));
});
