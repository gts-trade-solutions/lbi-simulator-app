import { parseBody, route } from "@/lib/api";
import { db } from "@/lib/db";
import { vehicleInput } from "@/lib/schemas";

export const GET = route(async () => {
  return db.vehicle.findMany({ orderBy: { updatedAt: "desc" } });
});

export const POST = route(async (request: Request) => {
  const data = await parseBody(request, vehicleInput);
  return db.vehicle.create({ data });
});
