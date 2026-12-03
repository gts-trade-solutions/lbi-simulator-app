import { parseBody, route } from "@/lib/api";
import { db } from "@/lib/db";
import { projectInput } from "@/lib/schemas";

export const GET = route(async () => {
  return db.project.findMany({
    orderBy: { updatedAt: "desc" },
    include: { _count: { select: { scenes: true } } },
  });
});

export const POST = route(async (request: Request) => {
  const data = await parseBody(request, projectInput);
  return db.project.create({ data });
});
