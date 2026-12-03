"use client";

import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Lock } from "lucide-react";
import { Button, inputClass, Notice } from "@/components/ui";
import { setPhotoShare } from "@/lib/photo";
import type { SharedScene } from "@/lib/share";

// The viewer uses the map and canvas APIs, which only exist in the browser.
const SceneEditor = dynamic(() => import("@/components/SceneEditor").then((m) => m.SceneEditor), {
  ssr: false,
  loading: () => <p className="p-6 text-sm text-slate-500">Loading the location…</p>,
});

type State = { kind: "loading" } | { kind: "pin" } | { kind: "gone"; message: string } | { kind: "ready"; scene: SharedScene };

async function fetchShared(token: string): Promise<State> {
  try {
    const res = await fetch(`/api/share/${encodeURIComponent(token)}`);
    if (res.status === 401) return { kind: "pin" };
    const body = await res.json().catch(() => null);
    if (!res.ok) return { kind: "gone", message: body?.error ?? "This link is not available." };
    return { kind: "ready", scene: body as SharedScene };
  } catch {
    return { kind: "gone", message: "The page could not be loaded. Check your internet connection and try again." };
  }
}

/** View-only page for clients, opened from a share link. No sign-in. */
export default function ViewPage() {
  const { token } = useParams<{ token: string }>();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [pin, setPin] = useState("");
  const [pinError, setPinError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Counts up after a correct PIN, to fetch the scene again.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetchShared(token).then((next) => {
      if (cancelled) return;
      if (next.kind === "ready") setPhotoShare(token);
      setState(next);
    });
    return () => {
      cancelled = true;
      setPhotoShare(null);
    };
  }, [token, attempt]);

  const unlock = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setPinError(null);
    try {
      const res = await fetch(`/api/share/${encodeURIComponent(token)}/unlock`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin }),
      });
      if (res.ok) setAttempt((n) => n + 1);
      else setPinError((await res.json().catch(() => null))?.error ?? "The PIN could not be checked.");
    } catch {
      setPinError("The PIN could not be checked. Check your internet connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  if (state.kind === "ready") return <SceneEditor key={token} sceneId={`shared-${token}`} shared={state.scene} />;

  return (
    <main className="flex min-h-full items-center justify-center p-6">
      <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6">
        {state.kind === "loading" ? <p className="text-sm text-slate-500">Loading…</p> : null}
        {state.kind === "gone" ? (
          <>
            <h1 className="text-base font-semibold text-slate-900">Link not available</h1>
            <p className="mt-1 text-sm text-slate-600">{state.message}</p>
            <p className="mt-3 text-sm text-slate-600">Ask the person who sent it for a new link.</p>
          </>
        ) : null}
        {state.kind === "pin" ? (
          <form onSubmit={unlock}>
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-700">
              <Lock size={18} />
            </span>
            <h1 className="mt-3 text-base font-semibold text-slate-900">Enter the PIN</h1>
            <p className="mt-1 text-sm text-slate-600">This page is protected. The PIN was sent to you with the link.</p>
            <label className="mt-4 block">
              <span className="mb-1 block text-xs font-medium text-slate-600">PIN</span>
              <input
                className={inputClass}
                inputMode="numeric"
                autoComplete="off"
                autoFocus
                maxLength={8}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
              />
            </label>
            {pinError ? (
              <div className="mt-3">
                <Notice>{pinError}</Notice>
              </div>
            ) : null}
            <Button type="submit" variant="primary" className="mt-4 w-full" disabled={busy || pin.length < 4}>
              {busy ? "Checking…" : "Open"}
            </Button>
          </form>
        ) : null}
      </div>
    </main>
  );
}
