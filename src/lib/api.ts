import { NextResponse } from "next/server";
import { ZodError, type ZodType } from "zod";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export const notFound = (what: string) => new HttpError(404, `${what} not found`);

export async function parseBody<T>(request: Request, schema: ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw new HttpError(400, "Request body is not valid JSON");
  }
  return schema.parse(raw);
}

/** Wrap a route handler so errors become JSON responses with a sensible status. */
export function route<A extends unknown[]>(handler: (...args: A) => Promise<Response | object>) {
  return async (...args: A): Promise<Response> => {
    try {
      const result = await handler(...args);
      return result instanceof Response ? result : NextResponse.json(result);
    } catch (err) {
      if (err instanceof HttpError) return NextResponse.json({ error: err.message }, { status: err.status });
      if (err instanceof ZodError) {
        const first = err.issues[0];
        const where = first?.path.join(".") || "input";
        return NextResponse.json({ error: `${where}: ${first?.message ?? "invalid"}` }, { status: 400 });
      }
      console.error(err);
      const code = (err as { code?: string; errorCode?: string }).code ?? (err as { errorCode?: string }).errorCode;
      if (code === "P2025") return NextResponse.json({ error: "Record not found" }, { status: 404 });
      const cannotConnect = (err as { name?: string }).name === "PrismaClientInitializationError";
      if (cannotConnect || code === "P1000" || code === "P1001" || code === "P1003") {
        return NextResponse.json(
          { error: "Cannot reach the database. Check DATABASE_URL in .env and that MySQL is running." },
          { status: 503 },
        );
      }
      if (code === "P2021") {
        return NextResponse.json({ error: "Database tables are missing. Run: npm run db:migrate" }, { status: 503 });
      }
      return NextResponse.json({ error: "Something went wrong on the server" }, { status: 500 });
    }
  };
}

export type Ctx = { params: Promise<{ id: string }> };
