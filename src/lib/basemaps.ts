import type { StyleSpecification } from "maplibre-gl";
import { ESRI_PROTOCOL } from "./esri-tiles";

export interface GoogleTiles {
  key: string;
  session: string;
}

export interface Basemap {
  id: string;
  label: string;
  attribution: string;
  /** Deepest zoom the provider serves; the map magnifies beyond it. */
  maxzoom: number;
  tiles: (google: GoogleTiles | null) => string[] | null;
}

export const BASEMAPS: Basemap[] = [
  {
    id: "satellite",
    label: "Satellite",
    attribution: "Imagery © Esri, Maxar, Earthstar Geographics",
    // Imagery depth varies by area. The loader fills deeper levels from the deepest one that exists.
    maxzoom: 21,
    tiles: () => [`${ESRI_PROTOCOL}://{z}/{x}/{y}`],
  },
  {
    id: "google-satellite",
    label: "Satellite (Google)",
    attribution: "Imagery © Google",
    maxzoom: 21,
    tiles: (g) =>
      g
        ? [`https://tile.googleapis.com/v1/2dtiles/{z}/{x}/{y}?session=${encodeURIComponent(g.session)}&key=${encodeURIComponent(g.key)}`]
        : null,
  },
  {
    id: "streets",
    label: "Normal map",
    attribution: "© OpenStreetMap contributors",
    maxzoom: 19,
    tiles: () => ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
  },
];

export function availableBasemaps(google: GoogleTiles | null): Basemap[] {
  return BASEMAPS.filter((b) => b.tiles(google) !== null);
}

export function basemapStyle(id: string, google: GoogleTiles | null): { style: StyleSpecification; basemap: Basemap } {
  const basemap = BASEMAPS.find((b) => b.id === id && b.tiles(google)) ?? BASEMAPS[0];
  const style: StyleSpecification = {
    version: 8,
    sources: {
      base: {
        type: "raster",
        tiles: basemap.tiles(google) ?? [],
        tileSize: 256,
        maxzoom: basemap.maxzoom,
        attribution: basemap.attribution,
      },
    },
    layers: [
      { id: "background", type: "background", paint: { "background-color": "#dfe3e8" } },
      { id: "base", type: "raster", source: "base" },
    ],
  };
  return { style, basemap };
}
