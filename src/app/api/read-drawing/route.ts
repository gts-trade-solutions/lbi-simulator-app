import { z } from "zod";
import { parseBody, route } from "@/lib/api";
import { aiReaderAvailable, readDrawingWithClaude } from "@/lib/pdf/ai-read";

const bodySchema = z.object({
  kind: z.enum(["dimensions", "turning", "stability"]),
  mediaType: z.enum(["image/png", "image/jpeg"]),
  /** Base64 image of the drawing, rendered in the browser. */
  data: z.string().min(100).max(7_000_000),
});

/** Tells the browser whether drawings can be read by Claude (an API key is set). */
export const GET = route(async () => ({ available: aiReaderAvailable() }));

/** Reads a vehicle drawing with Claude and returns the values it found. */
export const POST = route(async (request: Request) => {
  const body = await parseBody(request, bodySchema);
  return readDrawingWithClaude(body.kind, body.mediaType, body.data);
});
