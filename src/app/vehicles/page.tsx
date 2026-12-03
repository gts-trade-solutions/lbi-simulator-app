"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { AppShell, PageHeader } from "@/components/AppShell";
import { Button, EmptyState, Notice } from "@/components/ui";
import { api, errorMessage, type VehicleRow } from "@/lib/client";
import { overallLength, vehicleConfigSchema } from "@/lib/sim/types";

export default function VehiclesPage() {
  const [vehicles, setVehicles] = useState<VehicleRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<VehicleRow[]>("/api/vehicles")
      .then(setVehicles)
      .catch((err) => setError(errorMessage(err)));
  }, []);

  return (
    <AppShell>
      <PageHeader
        title="Vehicles"
        subtitle="Saved vehicle configurations, reusable across projects."
        actions={
          <Link href="/vehicles/new">
            <Button variant="primary">
              <Plus size={16} /> New vehicle
            </Button>
          </Link>
        }
      />
      {error ? (
        <div className="mb-4">
          <Notice>{error}</Notice>
        </div>
      ) : null}
      {vehicles === null ? (
        error ? null : <p className="text-sm text-slate-500">Loading…</p>
      ) : vehicles.length === 0 ? (
        <EmptyState title="No vehicles yet">
          Add one by uploading its dimensions drawing and turning radius diagram.
        </EmptyState>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {vehicles.map((v) => {
            const parsed = vehicleConfigSchema.safeParse(v.config);
            return (
              <Link
                key={v.id}
                href={`/vehicles/${v.id}`}
                className="rounded-lg border border-slate-200 bg-white p-4 transition-shadow hover:shadow-md"
              >
                <p className="font-medium text-slate-900">{v.name}</p>
                {parsed.success ? (
                  <p className="mt-1 text-sm text-slate-500">
                    {overallLength(parsed.data).toFixed(2)} m long · load {parsed.data.load.length} ×{" "}
                    {parsed.data.load.width} m{parsed.data.load.weight !== null ? ` · ${parsed.data.load.weight} t` : ""} · {parsed.data.steering.mode === "steered" ? "steered rear" : "passive rear"}
                  </p>
                ) : (
                  <p className="mt-1 text-sm text-red-700">Saved data is incomplete. Open to fix.</p>
                )}
                <p className="mt-3 text-xs text-slate-500">Updated {new Date(v.updatedAt).toLocaleDateString()}</p>
              </Link>
            );
          })}
        </div>
      )}
    </AppShell>
  );
}
