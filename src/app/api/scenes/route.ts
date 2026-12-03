import { parseBody, route } from "@/lib/api";
import { db } from "@/lib/db";
import { sceneCreateInput } from "@/lib/schemas";
import { readSettings, sceneFromSettings } from "@/lib/settings";

export const POST = route(async (request: Request) => {
  const input = await parseBody(request, sceneCreateInput);
  // A new scene starts from the defaults on the Settings page.
  const settings = input.data ? null : await db.appSetting.findUnique({ where: { id: "app" } });
  return db.scene.create({
    data: {
      projectId: input.projectId,
      name: input.name,
      vehicleId: input.vehicleId ?? null,
      data: input.data ?? sceneFromSettings(readSettings(settings?.data)),
    },
  });
});
