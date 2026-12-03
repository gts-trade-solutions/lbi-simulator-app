import { parseBody, route } from "@/lib/api";
import { db } from "@/lib/db";
import { appSettingsSchema, readSettings } from "@/lib/settings";

/** The app has one settings record, shared by everyone who signs in. */
const ID = "app";

export const GET = route(async () => {
  const row = await db.appSetting.findUnique({ where: { id: ID } });
  return readSettings(row?.data);
});

export const PUT = route(async (request: Request) => {
  const data = await parseBody(request, appSettingsSchema);
  await db.appSetting.upsert({ where: { id: ID }, create: { id: ID, data }, update: { data } });
  return data;
});
