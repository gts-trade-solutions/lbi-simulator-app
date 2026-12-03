"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Plus } from "lucide-react";
import { AppShell, PageHeader } from "@/components/AppShell";
import { Button, Card, EmptyState, Notice, TextField } from "@/components/ui";
import { api, errorMessage, type ProjectRow } from "@/lib/client";

export default function ProjectsPage() {
  const [projects, setProjects] = useState<ProjectRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [client, setClient] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api<ProjectRow[]>("/api/projects")
      .then(setProjects)
      .catch((err) => setError(errorMessage(err)));
  }, []);
  useEffect(load, [load]);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const project = await api<ProjectRow>("/api/projects", {
        method: "POST",
        json: { name, client: client || null },
      });
      window.location.href = `/projects/${project.id}`;
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <AppShell>
      <PageHeader
        title="Projects"
        subtitle="Each project holds the simulation locations for one route survey."
        actions={
          <Button variant="primary" onClick={() => setCreating(true)}>
            <Plus size={16} /> New project
          </Button>
        }
      />
      {error ? (
        <div className="mb-4">
          <Notice>{error}</Notice>
        </div>
      ) : null}

      {creating ? (
        <Card title="New project" className="mb-5">
          <form onSubmit={create} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <TextField label="Project name" value={name} onChange={(e) => setName(e.target.value)} autoFocus required />
            <TextField label="Client (optional)" value={client} onChange={(e) => setClient(e.target.value)} />
            <div className="flex gap-2">
              <Button type="submit" variant="primary" disabled={busy || !name.trim()}>
                Create
              </Button>
              <Button onClick={() => setCreating(false)}>Cancel</Button>
            </div>
          </form>
        </Card>
      ) : null}

      {projects === null ? (
        error ? null : <p className="text-sm text-slate-500">Loading…</p>
      ) : projects.length === 0 ? (
        <EmptyState title="No projects yet">Create a project, then add a location for each critical turn.</EmptyState>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {projects.map((p) => (
            <Link
              key={p.id}
              href={`/projects/${p.id}`}
              className="rounded-lg border border-slate-200 bg-white p-4 transition-shadow hover:shadow-md"
            >
              <p className="font-medium text-slate-900">{p.name}</p>
              <p className="mt-0.5 text-sm text-slate-500">{p.client || "No client set"}</p>
              <p className="mt-3 text-xs text-slate-500">
                {p._count?.scenes ?? 0} {p._count?.scenes === 1 ? "location" : "locations"} · updated{" "}
                {new Date(p.updatedAt).toLocaleDateString()}
              </p>
            </Link>
          ))}
        </div>
      )}
    </AppShell>
  );
}
