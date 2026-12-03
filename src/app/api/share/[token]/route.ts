import { notFound, route } from "@/lib/api";
import { db } from "@/lib/db";
import { googleTiles } from "@/lib/google-tiles";
import { readSettings } from "@/lib/settings";
import type { SharedScene } from "@/lib/share";
import { openLink, readOptions } from "@/lib/share-server";
import { defaultSceneData, sceneDataSchema } from "@/lib/sim/types";

type Ctx = { params: Promise<{ token: string }> };

/**
 * The scene behind a view-only link. Open to anyone who has the link (and its PIN, if set);
 * there is no matching route that writes, so nothing can be changed through a link.
 */
export const GET = route(async (request: Request, ctx: Ctx) => {
  const { token } = await ctx.params;
  const link = await openLink(request, token);
  const options = readOptions(link.options);
  const scene = await db.scene.findUnique({
    where: { id: link.sceneId },
    include: { project: { select: { name: true } }, vehicle: { select: { name: true, config: true } } },
  });
  if (!scene) throw notFound("Location");
  const parsed = sceneDataSchema.safeParse(scene.data);
  const data = parsed.success ? parsed.data : defaultSceneData;
  const settings = await db.appSetting.findUnique({ where: { id: "app" } });

  const shared: SharedScene = {
    name: scene.name,
    project: scene.project.name,
    data: {
      ...data,
      // Open in a view the link allows, whatever the scene was last saved with.
      basemap: options.maps === "streets" ? "streets" : options.maps === "satellite" && data.basemap === "streets" ? "satellite" : data.basemap,
      // Leave out what the link does not show, so it never reaches the viewer's browser.
      obstacles: options.notes ? data.obstacles : data.obstacles.map((o) => ({ ...o, note: "" })),
      // The view page opens without the numbered path points; the viewer can switch them on if the link allows it.
      display: { ...data.display, points: false },
      dimensions: !options.dimensions ? [] : options.notes ? data.dimensions : data.dimensions.map((m) => ({ ...m, note: "" })),
      waypoints: options.notes ? data.waypoints : data.waypoints.map((w) => ({ x: w.x, y: w.y, cusp: w.cusp })),
      hazards: !options.hazards ? [] : options.notes ? data.hazards : data.hazards.map((h) => ({ ...h, note: "" })),
    },
    vehicle: scene.vehicle,
    options,
    settings: readSettings(settings?.data),
    google: await googleTiles(),
  };
  return shared;
});
