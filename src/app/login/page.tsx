"use client";

import { BrandLogo } from "@/components/BrandLogo";
import { useState, type FormEvent } from "react";
import { Button, Notice, TextField } from "@/components/ui";
import { api, errorMessage } from "@/lib/client";

export default function LoginPage() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/api/auth/login", { method: "POST", json: { password } });
      window.location.href = "/";
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-full items-center justify-center px-4">
      <form onSubmit={submit} className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-6 flex flex-col items-center text-center">
          <BrandLogo mark className="h-28" />
          <h1 className="mt-4 text-base font-semibold text-slate-900">LBI Vehicle Simulation</h1>
          <p className="text-xs text-slate-500">Route survey team sign-in</p>
        </div>
        <TextField
          label="Password"
          type="password"
          autoFocus
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {error ? (
          <div className="mt-3">
            <Notice>{error}</Notice>
          </div>
        ) : null}
        <Button type="submit" variant="primary" className="mt-4 w-full" disabled={busy || !password}>
          {busy ? "Signing in…" : "Sign in"}
        </Button>
      </form>
    </div>
  );
}
