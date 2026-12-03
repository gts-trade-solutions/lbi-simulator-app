"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ChevronLeft, MapPinned, Plus, Trash2 } from "lucide-react";
import { confirmDialog } from "@/components/confirm";
import { AppShell, PageHeader } from "@/components/AppShell";
import { Button, Card, EmptyState, inputClass, Notice, TextField } from "@/components/ui";
import { api, errorMessage, type ProjectRow, type VehicleRow } from "@/lib/client";

export default function ProjectPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [project, setProject] = useState<ProjectRow | null>(null);
  const [vehicles, setVehicles] = useState<VehicleRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [vehicleId, setVehicleId] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api<ProjectRow>(`/api/projects/${id}`)
      .then(setProject)
      .catch((err) => setError(errorMessage(err)));
    api<VehicleRow[]>("/api/vehicles")
      .then((rows) => {
        setVehicles(rows);
        setVehicleId((current) => current || rows[0]?.id || "");
      })
      .catch(() => undefined);
  }, [id]);
  useEffect(load, [load]);

  const createScene = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const scene = await api<{ id: string }>("/api/scenes", {
        method: "POST",
        json: { projectId: id, name, vehicleId: vehicleId || null },
      });
      router.push(`/scenes/${scene.id}`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  const removeScene = async (sceneId: string, sceneName: string) => {
    const ok = await confirmDialog({
      title: `Delete the location "${sceneName}"?`,
      message: "Its path, obstacles and hazard pins are deleted. This cannot be undone.",
      confirmLabel: "Delete location",
    });
    if (!ok) return;
    try {
      await api(`/api/scenes/${sceneId}`, { method: "DELETE" });
      load();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const removeProject = async () => {
    if (!project) return;
    const ok = await confirmDialog({
      title: `Delete the project "${project.name}"?`,
      message: "The project and all its locations are deleted. This cannot be undone.",
      confirmLabel: "Delete project",
    });
    if (!ok) return;
    try {
      await api(`/api/projects/${id}`, { method: "DELETE" });
      router.push("/");
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <AppShell>
      <Link href="/" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
        <ChevronLeft size={15} /> Projects
      </Link>
      <PageHeader
        title={project?.name ?? "Project"}
        subtitle={project ? project.client || "No client set" : undefined}
        actions={
          <>
            <Button variant="danger" onClick={removeProject} disabled={!project}>
              <Trash2 size={15} /> Delete project
            </Button>
            <Button variant="primary" onClick={() => setCreating(true)} disabled={!project}>
              <Plus size={16} /> New location
            </Button>
          </>
        }
      />
      {error ? (
        <div className="mb-4">
          <Notice>{error}</Notice>
        </div>
      ) : null}

      {creating ? (
        <Card title="New location" className="mb-5">
          {vehicles.length === 0 ? (
            <div className="mb-3">
              <Notice tone="warn">
                There are no vehicles yet. You can create the location now and pick a vehicle later, or{" "}
                <Link href="/vehicles/new" className="font-medium underline">
                  add a vehicle
                </Link>{" "}
                first.
              </Notice>
            </div>
          ) : null}
          <form onSubmit={createScene} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <TextField
              label="Location name"
              placeholder="e.g. Junction at km 42"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
              required
            />
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-600">Vehicle</span>
              <select className={inputClass} value={vehicleId} onChange={(e) => setVehicleId(e.target.value)}>
                <option value="">Choose later</option>
                {vehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex gap-2">
              <Button type="submit" variant="primary" disabled={busy || !name.trim()}>
                Create and open
              </Button>
              <Button onClick={() => setCreating(false)}>Cancel</Button>
            </div>
          </form>
        </Card>
      ) : null}

      {!project ? (
        error ? null : <p className="text-sm text-slate-500">Loading…</p>
      ) : project.scenes?.length ? (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          {project.scenes.map((s) => (
            <div key={s.id} className="flex items-center gap-3 border-b border-slate-100 px-4 py-3 last:border-b-0">
              <MapPinned size={18} className="shrink-0 text-blue-600" />
              <Link href={`/scenes/${s.id}`} className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-slate-900 hover:underline">{s.name}</p>
                <p className="text-xs text-slate-500">
                  {s.vehicle?.name ?? "No vehicle selected"} · updated {new Date(s.updatedAt).toLocaleString()}
                </p>
              </Link>
              <Link href={`/scenes/${s.id}`}>
                <Button size="sm">Open</Button>
              </Link>
              <Button size="sm" variant="ghost" aria-label={`Delete ${s.name}`} onClick={() => removeScene(s.id, s.name)}>
                <Trash2 size={15} />
              </Button>
            </div>
          ))}
        </div>
      ) : (
        <EmptyState title="No locations yet">Add a location for each critical turn or point on the route.</EmptyState>
      )}
    </AppShell>
  );
}
