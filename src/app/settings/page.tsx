"use client";

import { useEffect, useState } from "react";
import { RotateCcw, Save } from "lucide-react";
import { AppShell, PageHeader } from "@/components/AppShell";
import { confirmDialog } from "@/components/confirm";
import { Button, Card, inputClass, Notice, NumberField } from "@/components/ui";
import { api, errorMessage } from "@/lib/client";
import { BASEMAPS } from "@/lib/basemaps";
import { defaultSettings, type AppSettings } from "@/lib/settings";

const SHOW: [keyof AppSettings["scene"]["show"], string][] = [
  ["vehicle", "Vehicle"],
  ["swept", "Swept path"],
  ["margin", "Clearance margin"],
  ["path", "Path line"],
  ["points", "Path points"],
  ["obstacles", "Obstacles and pins"],
  ["labels", "Obstacle labels"],
  ["dimensions", "Dimensions"],
];

const COLOUR_GROUPS: { title: string; items: [keyof AppSettings["colors"], string][] }[] = [
  {
    title: "Movement",
    items: [
      ["swept", "Swept path"],
      ["margin", "Clearance margin band"],
      ["pathForward", "Path, forward leg"],
      ["pathReverse", "Path, reverse leg"],
      ["limit", "Steering limit exceeded"],
    ],
  },
  {
    title: "Obstacles and pins",
    items: [
      ["obstacleHit", "Obstacle hit, or too low"],
      ["obstacleMargin", "Obstacle inside the margin"],
      ["obstacleClear", "Obstacle clear"],
      ["obstacleUnknown", "Overhead, height not entered"],
      ["obstacleRemove", "To be removed or filled"],
      ["hazard", "Hazard pin"],
      ["dimension", "Dimension line"],
    ],
  },
];

export default function SettingsPage() {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    api<AppSettings>("/api/settings")
      .then(setSettings)
      .catch((err) => setError(errorMessage(err)));
  }, []);

  // Closing or reloading the tab with unsaved settings asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const change = (fn: (s: AppSettings) => AppSettings) => {
    setSettings((s) => (s ? fn(s) : s));
    setDirty(true);
    setSaved(false);
  };

  const save = async () => {
    if (!settings) return;
    setSaving(true);
    setError(null);
    try {
      setSettings(await api<AppSettings>("/api/settings", { method: "PUT", json: settings }));
      setDirty(false);
      setSaved(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppShell>
      <PageHeader
        title="Settings"
        subtitle="Defaults shared by everyone who uses the app."
        actions={
          <>
            <span className="text-xs text-slate-500" role="status">
              {dirty ? "Unsaved changes" : saved ? "Saved" : ""}
            </span>
            <Button
              disabled={!settings}
              onClick={async () => {
                const ok = await confirmDialog({
                  title: "Reset all settings?",
                  message:
                    "Every default and colour on this page goes back to its original value, for everyone who uses the app. Your current values are replaced once you press Save; until then you can leave the page to keep them.",
                  confirmLabel: "Reset settings",
                });
                if (ok) change(() => defaultSettings);
              }}
            >
              <RotateCcw size={15} /> Reset to original
            </Button>
            <Button variant="primary" onClick={save} disabled={!settings || !dirty || saving}>
              <Save size={15} /> {saving ? "Saving…" : "Save"}
            </Button>
          </>
        }
      />
      {error ? (
        <div className="mb-4">
          <Notice>{error}</Notice>
        </div>
      ) : null}
      {!settings ? (
        error ? null : <p className="text-sm text-slate-500">Loading…</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="New locations start with">
            <p className="mb-3 text-xs text-slate-500">
              These fill in a location when it is created. Locations that already exist keep their own values, and every location can
              still be changed in the editor.
            </p>
            <div className="grid grid-cols-3 gap-3">
              <NumberField
                label="Speed"
                unit="km/h"
                step={0.5}
                min={0.5}
                max={60}
                value={settings.scene.speedKmh}
                onChange={(v) => v !== null && v > 0 && v <= 60 && change((s) => ({ ...s, scene: { ...s.scene, speedKmh: v } }))}
              />
              <NumberField
                label="Side clearance margin"
                unit="cm"
                step={5}
                min={0}
                max={1000}
                value={Math.round(settings.scene.lateralMargin * 1000) / 10}
                onChange={(v) => v !== null && v >= 0 && v <= 1000 && change((s) => ({ ...s, scene: { ...s.scene, lateralMargin: v / 100 } }))}
              />
              <NumberField
                label="Overhead margin"
                unit="cm"
                step={5}
                min={0}
                max={1000}
                value={Math.round(settings.scene.overheadMargin * 1000) / 10}
                onChange={(v) => v !== null && v >= 0 && v <= 1000 && change((s) => ({ ...s, scene: { ...s.scene, overheadMargin: v / 100 } }))}
              />
            </div>
            <label className="mt-3 block">
              <span className="mb-1 block text-xs font-medium text-slate-600">Map view</span>
              <select
                className={inputClass}
                value={settings.scene.basemap}
                onChange={(e) => change((s) => ({ ...s, scene: { ...s.scene, basemap: e.target.value } }))}
              >
                {BASEMAPS.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.label}
                  </option>
                ))}
              </select>
              <span className="mt-1 block text-xs text-slate-500">
                &quot;Satellite (Google)&quot; needs a Google Maps key on the server; without one the standard satellite view is
                used.
              </span>
            </label>
            <fieldset className="mt-3">
              <legend className="mb-1 text-xs font-medium text-slate-600">Shown on the map</legend>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-sm text-slate-700">
                {SHOW.map(([key, label]) => (
                  <label key={key} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={settings.scene.show[key]}
                      onChange={(e) =>
                        change((s) => ({ ...s, scene: { ...s.scene, show: { ...s.scene.show, [key]: e.target.checked } } }))
                      }
                    />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>
          </Card>

          <div className="space-y-4">
          <Card title="Saving locations">
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={settings.autosave.enabled}
                onChange={(e) => change((s) => ({ ...s, autosave: { ...s.autosave, enabled: e.target.checked } }))}
              />
              Autosave is on when a location is opened
            </label>
            <div className="mt-3 max-w-48">
              <NumberField
                label="Save after the last change"
                unit="s"
                step={1}
                min={1}
                max={120}
                value={settings.autosave.delaySeconds}
                onChange={(v) => v !== null && v >= 1 && v <= 120 && change((s) => ({ ...s, autosave: { ...s.autosave, delaySeconds: v } }))}
              />
            </div>
            <p className="mt-2 text-xs text-slate-500">
              Autosave can also be switched on and off in the location editor&apos;s top bar. The Save button and Ctrl+S always work.
            </p>
          </Card>
          <Card title="Video export starts with">
            <p className="mb-3 text-xs text-slate-500">The export window opens with these choices. They can be changed for each video.</p>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-slate-600">Frame rate</span>
                <select
                  className={inputClass}
                  value={settings.video.fps}
                  onChange={(e) => change((s) => ({ ...s, video: { ...s.video, fps: Number(e.target.value) as 30 | 60 } }))}
                >
                  <option value={30}>30 frames per second</option>
                  <option value={60}>60 frames per second</option>
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-slate-600">Video speed</span>
                <select
                  className={inputClass}
                  value={settings.video.speed}
                  onChange={(e) => change((s) => ({ ...s, video: { ...s.video, speed: Number(e.target.value) as 1 | 2 | 4 | 8 } }))}
                >
                  {[1, 2, 4, 8].map((v) => (
                    <option key={v} value={v}>
                      {v === 1 ? "Real time" : `${v}× faster`}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </Card>
          </div>

          <Card title="Colours" className="lg:col-span-2">
            <p className="mb-3 text-xs text-slate-500">
              Colours apply to every location, old and new, on screen and in exported video. Result colours are also written out in
              words in the lists, so they do not have to carry the meaning alone.
            </p>
            <div className="grid gap-5 md:grid-cols-2">
              {COLOUR_GROUPS.map((group) => (
                <fieldset key={group.title}>
                  <legend className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{group.title}</legend>
                  <div className="space-y-2">
                    {group.items.map(([key, label]) => (
                      <label key={key} className="flex items-center gap-3 text-sm text-slate-700">
                        <input
                          type="color"
                          className="h-8 w-12 cursor-pointer rounded border border-slate-300 bg-white p-0.5"
                          value={settings.colors[key]}
                          onChange={(e) => change((s) => ({ ...s, colors: { ...s.colors, [key]: e.target.value } }))}
                        />
                        <span className="flex-1">{label}</span>
                        <code className="text-xs text-slate-500">{settings.colors[key]}</code>
                      </label>
                    ))}
                  </div>
                </fieldset>
              ))}
            </div>
            <div className="mt-5 grid max-w-md grid-cols-2 gap-3">
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-slate-600">Clearance margin drawn as</span>
                <select
                  className={inputClass}
                  value={settings.margin.style}
                  onChange={(e) => change((s) => ({ ...s, margin: { ...s.margin, style: e.target.value as "band" | "line" } }))}
                >
                  <option value="band">A band as wide as the margin</option>
                  <option value="line">A line along its outer edge</option>
                </select>
              </label>
              {settings.margin.style === "line" ? (
                <NumberField
                  label="Line thickness"
                  unit="px"
                  step={1}
                  min={1}
                  max={12}
                  value={settings.margin.lineWidth}
                  onChange={(v) => v !== null && v >= 1 && v <= 12 && change((s) => ({ ...s, margin: { ...s.margin, lineWidth: v } }))}
                />
              ) : (
                <span />
              )}
              <NumberField
                label="Swept path strength"
                unit="%"
                step={5}
                min={5}
                max={100}
                value={Math.round(settings.opacity.swept * 100)}
                onChange={(v) => v !== null && v >= 5 && v <= 100 && change((s) => ({ ...s, opacity: { ...s.opacity, swept: v / 100 } }))}
                hint="100% hides the map under it."
              />
              <NumberField
                label={settings.margin.style === "line" ? "Margin line strength" : "Margin band strength"}
                unit="%"
                step={5}
                min={5}
                max={100}
                value={Math.round(settings.opacity.margin * 100)}
                onChange={(v) => v !== null && v >= 5 && v <= 100 && change((s) => ({ ...s, opacity: { ...s.opacity, margin: v / 100 } }))}
              />
            </div>
            <SweptPreview settings={settings} />
          </Card>
        </div>
      )}
    </AppShell>
  );
}

/** Width of the example swept path in the preview, in metres. */
const PREVIEW_SWEPT = 4.2;

/**
 * A straight piece of swept path drawn the way the scene editor draws it: the margin lies
 * outside the swept path only, as wide as the default side clearance margin, to scale.
 */
function SweptPreview({ settings }: { settings: AppSettings }) {
  const margin = settings.scene.lateralMargin;
  // 14 pixels per metre, less when a wide margin would not fit the box.
  const scale = Math.min(14, 150 / (PREVIEW_SWEPT + 2 * margin));
  const swept = PREVIEW_SWEPT * scale;
  const band = margin * scale;
  const line = settings.margin.style === "line";
  // A line cannot be thicker than the margin itself, as on the map.
  const edge = line ? Math.min(settings.margin.lineWidth, band) : band;
  return (
    <>
      <div className="relative mt-4 flex h-44 items-center justify-center overflow-hidden rounded-md bg-slate-600" aria-hidden>
        {band > 0 ? (
          <div
            className="absolute inset-x-0 box-border"
            style={{
              height: swept + 2 * band,
              borderTop: `${edge}px solid ${settings.colors.margin}`,
              borderBottom: `${edge}px solid ${settings.colors.margin}`,
              opacity: settings.opacity.margin,
            }}
          />
        ) : null}
        <div className="absolute inset-x-0" style={{ height: swept, background: settings.colors.swept, opacity: settings.opacity.swept }} />
        <div className="absolute inset-x-0 h-0.5" style={{ background: settings.colors.pathForward }} />
      </div>
      <p className="mt-1 text-xs text-slate-500">
        Preview, to scale: a {PREVIEW_SWEPT} m wide swept path with the path line along it and a{" "}
        {Math.round(margin * 1000) / 10} cm clearance margin on each side (the &quot;Side clearance margin&quot; above), over a dark
        road.
      </p>
    </>
  );
}
