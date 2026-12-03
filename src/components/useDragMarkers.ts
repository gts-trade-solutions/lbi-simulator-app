"use client";

import { Marker, type Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useRef, type RefObject } from "react";
import { toLngLat, toLocal, type LngLat } from "@/lib/geo";

export interface MarkerSpec {
  /** Position on the scene's local grid, in metres. */
  x: number;
  y: number;
  className: string;
  title: string;
}

export interface MarkerHandlers {
  onDrag: (index: number, x: number, y: number) => void;
  onClick?: (index: number) => void;
  onHover?: (index: number | null) => void;
}

/**
 * Keep a set of draggable map markers in step with `specs`. Pass a memoised `specs` array:
 * the markers are updated whenever it changes.
 */
export function useDragMarkers(
  mapRef: RefObject<MapLibreMap | null>,
  ready: boolean,
  origin: LngLat | null,
  specs: MarkerSpec[],
  handlers: MarkerHandlers,
  /** False on view-only pages: the markers can be clicked and hovered but not moved. */
  draggable = true,
) {
  const markersRef = useRef<Marker[]>([]);
  const latest = useRef({ handlers, origin });
  useEffect(() => {
    latest.current = { handlers, origin };
  });

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const markers = markersRef.current;
    const wanted = origin ? specs : [];
    while (markers.length > wanted.length) markers.pop()!.remove();
    wanted.forEach((spec, i) => {
      const lngLat = toLngLat(origin!, spec.x, spec.y);
      let marker = markers[i];
      if (!marker) {
        const el = document.createElement("div");
        el.appendChild(document.createElement("div"));
        marker = new Marker({ element: el, draggable }).setLngLat(lngLat).addTo(map);
        const self = marker;
        const index = () => markersRef.current.indexOf(self);
        self.on("drag", () => {
          const o = latest.current.origin;
          if (index() < 0 || !o) return;
          const pos = self.getLngLat();
          const [x, y] = toLocal(o, pos.lng, pos.lat);
          latest.current.handlers.onDrag(index(), x, y);
        });
        el.addEventListener("click", (ev) => {
          ev.stopPropagation();
          latest.current.handlers.onClick?.(index());
        });
        el.addEventListener("mouseenter", () => latest.current.handlers.onHover?.(index()));
        el.addEventListener("mouseleave", () => latest.current.handlers.onHover?.(null));
        markers[i] = marker;
      } else {
        const current = marker.getLngLat();
        if (Math.abs(current.lng - lngLat[0]) > 1e-9 || Math.abs(current.lat - lngLat[1]) > 1e-9) marker.setLngLat(lngLat);
      }
      const inner = marker.getElement().firstElementChild as HTMLElement;
      if (inner.className !== spec.className) inner.className = spec.className;
      if (inner.title !== spec.title) inner.title = spec.title;
    });
  }, [mapRef, ready, origin, specs, draggable]);

  // Remove the markers when the map goes away.
  useEffect(() => {
    if (!ready) return;
    const markers = markersRef.current;
    return () => {
      markers.forEach((m) => {
        try {
          m.remove();
        } catch {
          /* the map was removed first */
        }
      });
      markers.length = 0;
    };
  }, [ready]);
}
