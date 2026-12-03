"use client";

import { useEffect, useState } from "react";
import { Check, Copy, ExternalLink, Link2, RefreshCw, Unlink } from "lucide-react";
import { confirmDialog } from "@/components/confirm";
import { Button, inputClass, Notice } from "@/components/ui";
import { api, errorMessage } from "@/lib/client";
import { defaultShareOptions, type ShareInfo, type ShareOptions } from "@/lib/share";

const SHOWN: [keyof ShareOptions & ("notes" | "removal" | "hazards" | "dimensions" | "points" | "cautions" | "allowExport"), string, string][] = [
  ["cautions", "Cautions in the Checks section", "The messages about turns that are too tight and obstacles in conflict, and the all-clear messages."],
  ["points", "Path points", "Lets the viewer switch on the numbered points along the path. They start hidden and cannot be moved."],
  ["dimensions", "Dimensions", "The measurements drawn on the map, such as road widths."],
  ["hazards", "Hazard pins", "The numbered warning pins, with their photos."],
  ["notes", "Notes", "The notes written on obstacles and hazard pins."],
  ["removal", "Removal and filling list", "The list of obstacles to remove and pits to fill."],
  ["allowExport", "Let the viewer export the video", "Adds the Export video button to their page."],
];

/** Create, change or stop the view-only link of a scene. */
export function ShareDialog({ sceneId, sceneName, onClose }: { sceneId: string; sceneName: string; onClose: () => void }) {
  const [share, setShare] = useState<ShareInfo | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [options, setOptions] = useState<ShareOptions>(defaultShareOptions);
  const [usePin, setUsePin] = useState(false);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [changed, setChanged] = useState(false);

  const adopt = (info: ShareInfo | null) => {
    setShare(info);
    setOptions(info?.options ?? defaultShareOptions);
    setUsePin(info?.hasPin ?? false);
    setPin("");
    setChanged(false);
  };

  useEffect(() => {
    api<{ share: ShareInfo | null }>(`/api/scenes/${sceneId}/share`)
      .then((r) => adopt(r.share))
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setLoaded(true));
  }, [sceneId]);

  const url = share ? `${window.location.origin}/view/${share.token}` : "";
  const local = typeof window !== "undefined" && /^(localhost|127\.|\[::1\]|192\.168\.|10\.)/.test(window.location.hostname);
  const pinProblem = usePin && !(share?.hasPin && pin === "") && !/^\d{4,8}$/.test(pin);

  const put = async (newLink: boolean) => {
    setBusy(true);
    setError(null);
    try {
      // Keep the PIN as it is unless one was typed or the box was unticked.
      const pinValue = !usePin ? null : pin ? pin : undefined;
      const r = await api<{ share: ShareInfo }>(`/api/scenes/${sceneId}/share`, { method: "PUT", json: { options, pin: pinValue, newLink } });
      adopt(r.share);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const replaceLink = async () => {
    const ok = await confirmDialog({
      title: "Replace the link?",
      message: "A new address is created and the current one stops working at once. Anyone you sent it to will need the new link.",
      confirmLabel: "Replace link",
    });
    if (ok) await put(true);
  };

  const stop = async () => {
    const ok = await confirmDialog({
      title: "Stop sharing this location?",
      message: "The link stops working at once for everyone who has it. You can share the location again later, with a new link.",
      confirmLabel: "Stop sharing",
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/api/scenes/${sceneId}/share`, { method: "DELETE" });
      adopt(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("The link could not be copied. Select it and copy it by hand.");
    }
  };

  const set = (values: Partial<ShareOptions>) => {
    setOptions((o) => ({ ...o, ...values }));
    setChanged(true);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Share this location"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => {
        // Keep the editor's shortcuts (space, Delete, Escape) from acting behind the dialog.
        e.stopPropagation();
        if (e.key === "Escape") onClose();
      }}
    >
      <div className="max-h-full w-full max-w-lg overflow-y-auto rounded-xl bg-white p-5 shadow-xl">
        <h2 className="text-base font-semibold text-slate-900">Share &quot;{sceneName}&quot;</h2>
        <p className="mt-1 text-sm text-slate-500">
          Anyone with the link can view this location and play the movement, without signing in. They cannot change anything.
          The link always shows the location as it is now.
        </p>

        {!loaded ? <p className="mt-4 text-sm text-slate-500">Loading…</p> : null}
        {error ? (
          <div className="mt-3">
            <Notice>{error}</Notice>
          </div>
        ) : null}

        {loaded ? (
          <>
            {share ? (
              <div className="mt-4">
                <span className="mb-1 block text-xs font-medium text-slate-600">Link</span>
                <div className="flex gap-2">
                  <input className={`${inputClass} font-mono text-xs`} readOnly value={url} aria-label="View-only link" onFocus={(e) => e.target.select()} />
                  <Button onClick={copy}>
                    {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? "Copied" : "Copy"}
                  </Button>
                  <a href={url} target="_blank" rel="noreferrer" title="Open the view-only page in a new tab">
                    <Button aria-label="Open the view-only page in a new tab">
                      <ExternalLink size={15} />
                    </Button>
                  </a>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {share.expiresAt ? `Works until ${new Date(share.expiresAt).toLocaleString()}.` : "Works until you stop sharing."}
                  {share.hasPin ? " Protected by a PIN." : ""}
                </p>
                {local ? (
                  <div className="mt-2">
                    <Notice tone="warn">
                      This address only works on this computer or network. A client can open the link once the app is on its
                      public address.
                    </Notice>
                  </div>
                ) : null}
              </div>
            ) : null}

            <fieldset className="mt-4">
              <legend className="mb-1 text-xs font-medium text-slate-600">The viewer sees</legend>
              <p className="mb-2 text-xs text-slate-500">
                Always shown: the map, the vehicle and its swept path, the obstacles with their photos and check results, and
                the playback.
              </p>
              <div className="space-y-2">
                {SHOWN.map(([key, label, hint]) => (
                  <label key={key} className="flex items-start gap-2 text-sm text-slate-700">
                    <input type="checkbox" className="mt-0.5" checked={options[key]} onChange={(e) => set({ [key]: e.target.checked })} />
                    <span>
                      {label}
                      <span className="block text-xs text-slate-500">{hint}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>

            <label className="mt-4 block">
              <span className="mb-1 block text-xs font-medium text-slate-600">Map views the viewer can use</span>
              <select className={inputClass} value={options.maps} onChange={(e) => set({ maps: e.target.value as ShareOptions["maps"] })}>
                <option value="both">Satellite and normal map, with a switch</option>
                <option value="satellite">Satellite only</option>
                <option value="streets">Normal map only</option>
              </select>
            </label>

            <div className="mt-4 grid grid-cols-2 gap-3">
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-slate-600">The link stops working</span>
                <select
                  className={inputClass}
                  value={options.expiresInDays ?? ""}
                  onChange={(e) => set({ expiresInDays: e.target.value ? Number(e.target.value) : null })}
                >
                  <option value="">Only when I stop it</option>
                  {[1, 7, 30, 90].map((d) => (
                    <option key={d} value={d}>
                      After {d} day{d > 1 ? "s" : ""}
                    </option>
                  ))}
                </select>
                {options.expiresInDays && share ? (
                  <span className="mt-1 block text-xs text-slate-500">Counted from when you press &quot;Save changes&quot;.</span>
                ) : null}
              </label>
              <div>
                <label className="flex items-center gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={usePin}
                    onChange={(e) => {
                      setUsePin(e.target.checked);
                      setChanged(true);
                    }}
                  />
                  Ask for a PIN
                </label>
                {usePin ? (
                  <label className="mt-1.5 block">
                    <span className="sr-only">PIN, 4 to 8 digits</span>
                    <input
                      className={inputClass}
                      inputMode="numeric"
                      autoComplete="off"
                      maxLength={8}
                      placeholder={share?.hasPin ? "Unchanged: type to replace" : "4 to 8 digits"}
                      value={pin}
                      aria-invalid={pinProblem}
                      onChange={(e) => {
                        setPin(e.target.value.replace(/\D/g, ""));
                        setChanged(true);
                      }}
                    />
                    <span className="mt-1 block text-xs text-slate-500">
                      Send the PIN to the client separately from the link. It is not shown again after saving.
                    </span>
                  </label>
                ) : null}
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2">
              {share ? (
                <>
                  <Button variant="danger" onClick={stop} disabled={busy}>
                    <Unlink size={15} /> Stop sharing
                  </Button>
                  <Button onClick={replaceLink} disabled={busy || pinProblem}>
                    <RefreshCw size={15} /> Replace link
                  </Button>
                </>
              ) : null}
              <span className="ml-auto flex gap-2">
                <Button onClick={onClose}>Close</Button>
                {share ? (
                  <Button variant="primary" onClick={() => put(false)} disabled={busy || !changed || pinProblem}>
                    Save changes
                  </Button>
                ) : (
                  <Button variant="primary" onClick={() => put(false)} disabled={busy || pinProblem}>
                    <Link2 size={15} /> Create link
                  </Button>
                )}
              </span>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
