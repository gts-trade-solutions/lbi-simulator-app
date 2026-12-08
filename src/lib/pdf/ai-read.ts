import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { HttpError } from "@/lib/api";
import { dimensionsReadSchema, stabilityReadSchema, turningReadSchema, type AiRead } from "./ai-schema";

const MODEL = "claude-opus-5-5";

export const aiReaderAvailable = () => Boolean(process.env.ANTHROPIC_API_KEY);

const SYSTEM = `You read engineering drawings of heavy-haulage vehicle combinations for a route survey team. The values you return pre-fill a form that sets up a top-view simulation of the vehicle moving through tight road sections. A person compares every value with the drawing before saving.

A plausible but wrong value is worse than a missing one, because it may slip past that check. When a label is unreadable, or you cannot tell which dimension it belongs to, leave the field null and mention it in the notes.

Give every length in metres. Drawings label lengths as "12M", "4.2 M", "13900" or "13900 MM"; convert millimetres to metres. Follow each dimension line to its arrows or extension lines to see what it measures before deciding which field it belongs to. The same overall dimension is often labelled once in the side view and again in the plan view.

Write the notes for the survey team in plain language, in at most three short sentences: anything you could not read, anything ambiguous, and any labelled dimension that fits none of the fields. Leave the notes empty when there is nothing to report.`;

const DIMENSIONS = `This is a general-arrangement (dimensions) drawing of a loaded vehicle combination. Read it into these fields.

vehicleType
- "modular": a prime mover pulling, through a drawbar, a trailer built from hydraulic axle modules. There are usually two modules, joined by a spacer beam or with the load spanning between them on bolsters.
- "semi": a prime mover carrying the front of a semi-trailer (low-bed or similar) on its fifth wheel.
- "unknown": the drawing does not make this clear.

Lengths
- overallLength: nose of the prime mover to the rearmost point of the combination, including any load overhang.
- overallHeight: ground to the top of the load as carried.
- loadLength, loadWidth, loadHeight: the cargo itself.
- tractorLength, tractorWidth: the prime mover.
- tractorHeight: ground to the top of the prime mover's cab, only if a side view labels it.
- wheelDiameter: diameter of the trailer's wheels (not the prime mover's), only if the drawing labels it.
- trailerLength: front to rear of the semi-trailer (semi-trailers only).
- trailerWidth: width of the trailer deck or axle modules.
- frontModuleLength, spacerLength, rearModuleLength: the parts of a modular trailer, front to rear.
- drawbarLength: the gap between the rear of the prime mover and the front of a modular trailer.

Counts
- frontAxleLines, rearAxleLines: the number of axle lines in the front and rear axle module, counted from the wheels in the side view. For a semi-trailer put the trailer's axle lines in rearAxleLines and leave frontAxleLines null. Do not count the prime mover's axles.
- wheelSetsAcross: the number of wheel sets side by side on one axle line of the trailer, counted in a plan (top) view if the drawing has one. A pair of twin tyres mounted together counts as one set, so a line of eight tyres in four pairs is 4. Leave it null if no plan view shows the trailer's wheels.

Take a value from a label wherever there is one. tractorLength, tractorWidth, trailerLength, trailerWidth and drawbarLength may instead be measured from the drawing's proportions against a labelled length when they have no label: round such a value to the nearest 0.5 m and list the field in "estimated". Leave every other unlabelled length null.`;

const TURNING = `This is a turning radius (swept path) diagram for a vehicle combination. Read it into these fields.

- outerRadius: the radius of the outermost swept circle, the path of the outermost corner of the vehicle or load.
- innerRadius: the radius of the innermost swept circle, the path of the inner side closest to the turn centre.
- maxSteeringAngleDeg: the maximum steering or articulation angle in degrees, only if the diagram labels one.
- wheelSetsAcross: the number of wheel sets side by side on one axle line of the trailer, counted in a plan (top) view if the drawing has one. A pair of twin tyres mounted together counts as one set, so a line of eight tyres in four pairs is 4. Leave it null if no plan view shows the trailer's wheels.

Radii are usually labelled like "R24M" or "R18.8M". If the diagram labels more than two radii, use the largest and the smallest for these fields and describe the others in the notes.`;

const STABILITY = `This is a sideways (lateral) stability drawing: the loaded trailer seen from behind or from the front, usually once on level ground and once tilted on a cross slope. Read it into these fields.

- loadWidth, loadHeight: the cargo itself.
- overallHeight: ground to the top of the load as carried.
- safeTiltAngleDeg: the tilt angle the drawing labels on the tilted view, in degrees.
- cgHeight: ground to the centre of gravity. The centre of gravity is usually marked by a symbol, or is the point the vertical weight arrow starts from.
- wheelWidth: the distance across the outer edges of the outermost wheels of the trailer.

Take a value from a label wherever there is one. cgHeight and wheelWidth may instead be measured from the drawing's proportions against a labelled length when they have no label: round such a value to the nearest 0.1 m and list the field in "estimated". Measure cgHeight this way only when the drawing clearly marks the centre of gravity. Leave every other unlabelled value null.`;

const PROMPTS = { dimensions: DIMENSIONS, turning: TURNING, stability: STABILITY };
const SCHEMAS = { dimensions: dimensionsReadSchema, turning: turningReadSchema, stability: stabilityReadSchema };

/** Ask Claude to read one drawing. Throws an HttpError the browser can show when it cannot. */
export async function readDrawingWithClaude(kind: "dimensions" | "turning" | "stability", mediaType: "image/png" | "image/jpeg", data: string): Promise<AiRead> {
  if (!aiReaderAvailable()) throw new HttpError(503, "No Anthropic API key is set (ANTHROPIC_API_KEY in .env).");
  const client = new Anthropic({ maxRetries: 1, timeout: 120_000 });
  const schema = SCHEMAS[kind];
  try {
    const response = await client.beta.messages.parse({
      model: MODEL,
      max_tokens: 16000,
      // If the model declines a request, the API retries it on its default substitute model.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      // Accuracy matters far more than speed here, and only a few drawings are read per vehicle.
      output_config: { effort: "high", format: betaZodOutputFormat(schema) },
      system: SYSTEM,
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: mediaType, data } },
            { type: "text", text: PROMPTS[kind] },
          ],
        },
      ],
    });
    if (response.stop_reason === "refusal") throw new HttpError(502, "Claude declined to read this drawing.");
    if (response.stop_reason === "max_tokens" || !response.parsed_output) {
      throw new HttpError(502, "Claude did not return a complete reading.");
    }
    return { kind, result: response.parsed_output, model: response.model } as AiRead;
  } catch (err) {
    if (err instanceof HttpError) throw err;
    console.error("Drawing reader:", err);
    if (err instanceof Anthropic.AuthenticationError) {
      throw new HttpError(502, "the Anthropic API key was rejected; check ANTHROPIC_API_KEY in .env");
    }
    if (err instanceof Anthropic.PermissionDeniedError) {
      throw new HttpError(502, "the Anthropic API key is not allowed to use this model");
    }
    if (err instanceof Anthropic.RateLimitError) {
      throw new HttpError(502, "the Anthropic account is over its rate limit; try again in a minute");
    }
    if (err instanceof Anthropic.BadRequestError) {
      throw new HttpError(502, `Anthropic rejected the request: ${err.message}`);
    }
    if (err instanceof Anthropic.APIConnectionError) {
      throw new HttpError(502, "Anthropic could not be reached; check the server's internet connection");
    }
    if (err instanceof Anthropic.APIError) {
      throw new HttpError(502, `Anthropic returned an error (${err.status ?? "no status"})`);
    }
    throw err;
  }
}
