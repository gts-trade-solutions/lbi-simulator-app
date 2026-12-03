"use client";

import { useState, useSyncExternalStore } from "react";
import { Pause, Play, Rewind, SkipBack, SkipForward } from "lucide-react";
import type { Player } from "@/lib/player";

const SPEEDS = [0.5, 1, 2, 4, 8];

const clock = (seconds: number) => {
  const s = Math.max(0, seconds);
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(1).padStart(4, "0")}`;
};

export function PlaybackBar({
  player,
  distanceAt,
  totalDistance,
  reverseAt,
}: {
  player: Player;
  /** Distance travelled (m) at a given time. */
  distanceAt: (time: number) => number;
  totalDistance: number;
  reverseAt: (time: number) => boolean;
}) {
  useSyncExternalStore(player.subscribe, player.getVersion, player.getVersion);
  const [speed, setSpeed] = useState(1);
  const disabled = player.duration <= 0;
  const forward = player.playing && player.rate > 0;
  const backward = player.playing && player.rate < 0;

  const iconButton =
    "flex h-9 w-9 items-center justify-center rounded-md text-slate-100 hover:bg-white/15 disabled:opacity-40 disabled:hover:bg-transparent focus-visible:outline-2 focus-visible:outline-white";

  return (
    <div className="pointer-events-auto flex items-center gap-2 rounded-lg bg-slate-900/90 px-3 py-2 text-slate-100 shadow-lg backdrop-blur">
      <button type="button" className={iconButton} disabled={disabled} onClick={() => { player.pause(); player.seek(0); }} title="Back to start" aria-label="Back to start">
        <SkipBack size={17} />
      </button>
      <button
        type="button"
        className={`${iconButton} ${backward ? "bg-white/20" : ""}`}
        disabled={disabled}
        onClick={() => (backward ? player.pause() : player.play(-speed))}
        title="Rewind (play backwards)"
        aria-label="Rewind"
        aria-pressed={backward}
      >
        <Rewind size={17} />
      </button>
      <button
        type="button"
        className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-white"
        disabled={disabled}
        onClick={() => (forward ? player.pause() : player.play(speed))}
        title={forward ? "Pause (Space)" : "Play (Space)"}
        aria-label={forward ? "Pause" : "Play"}
      >
        {forward ? <Pause size={18} /> : <Play size={18} className="translate-x-px" />}
      </button>
      <button type="button" className={iconButton} disabled={disabled} onClick={() => { player.pause(); player.seek(player.duration); }} title="Jump to end" aria-label="Jump to end">
        <SkipForward size={17} />
      </button>

      <input
        type="range"
        aria-label="Seek"
        className="mx-2 min-w-0 flex-1 accent-blue-500"
        min={0}
        max={Math.max(player.duration, 0.01)}
        step={0.01}
        value={player.time}
        disabled={disabled}
        onChange={(e) => {
          player.pause();
          player.seek(Number(e.target.value));
        }}
      />

      <div className="w-40 shrink-0 text-right text-xs tabular-nums leading-tight">
        <div>
          {clock(player.time)} / {clock(player.duration)}
        </div>
        <div className="text-slate-300">
          {distanceAt(player.time).toFixed(1)} / {totalDistance.toFixed(1)} m
          {disabled ? "" : reverseAt(player.time) ? " · reverse" : " · forward"}
        </div>
      </div>

      <select
        aria-label="Playback speed"
        className="h-8 rounded-md border border-white/20 bg-slate-800 px-1.5 text-xs text-slate-100"
        value={speed}
        onChange={(e) => {
          const next = Number(e.target.value);
          setSpeed(next);
          player.setRate(player.rate < 0 ? -next : next);
        }}
      >
        {SPEEDS.map((s) => (
          <option key={s} value={s}>
            {s}×
          </option>
        ))}
      </select>
    </div>
  );
}
