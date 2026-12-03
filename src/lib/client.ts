/** Call the app's own API. Throws an Error carrying the server's message on failure. */
export async function api<T>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  const res = await fetch(url, {
    ...rest,
    headers: json !== undefined ? { "Content-Type": "application/json", ...rest.headers } : rest.headers,
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  if (res.status === 401 && typeof window !== "undefined" && window.location.pathname !== "/login") {
    window.location.href = "/login";
    throw new Error("Not signed in");
  }
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    /* not JSON */
  }
  if (!res.ok) {
    const message = (data as { error?: string } | null)?.error ?? `Request failed (${res.status})`;
    throw new Error(message);
  }
  return data as T;
}

export async function uploadFile(file: File): Promise<{ id: string; name: string }> {
  const form = new FormData();
  form.append("file", file);
  return api("/api/files", { method: "POST", body: form });
}

export const errorMessage = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong");

export interface VehicleRow {
  id: string;
  name: string;
  config: unknown;
  dimensionFileId: string | null;
  turningFileId: string | null;
  updatedAt: string;
}

export interface ProjectRow {
  id: string;
  name: string;
  client: string | null;
  notes: string | null;
  updatedAt: string;
  _count?: { scenes: number };
  scenes?: { id: string; name: string; updatedAt: string; vehicle: { id: string; name: string } | null }[];
}

export interface SceneRow {
  id: string;
  projectId: string;
  vehicleId: string | null;
  name: string;
  data: unknown;
  project: { id: string; name: string };
}
