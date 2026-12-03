"use client";

import { useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type Ref } from "react";

type Variant = "primary" | "secondary" | "ghost" | "danger";

const variants: Record<Variant, string> = {
  primary: "bg-blue-600 text-white hover:bg-blue-700 disabled:bg-blue-300",
  secondary: "bg-white text-slate-800 border border-slate-300 hover:bg-slate-50 disabled:text-slate-400",
  ghost: "text-slate-700 hover:bg-slate-200/70 disabled:text-slate-400",
  danger: "bg-white text-red-700 border border-red-200 hover:bg-red-50 disabled:text-red-300",
};

export function Button({
  variant = "secondary",
  size = "md",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md"; ref?: Ref<HTMLButtonElement> }) {
  const sizing = size === "sm" ? "h-8 px-2.5 text-xs" : "h-9 px-3.5 text-sm";
  return (
    <button
      type="button"
      {...props}
      className={`inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition-colors disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${sizing} ${variants[variant]} ${className}`}
    />
  );
}

export const inputClass =
  "h-9 w-full rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600 disabled:bg-slate-100";

export function TextField({
  label,
  hint,
  className = "",
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1 block text-xs font-medium text-slate-600">{label}</span>
      <input {...props} className={inputClass} />
      {hint ? <span className="mt-1 block text-xs text-slate-500">{hint}</span> : null}
    </label>
  );
}

const numberText = (v: number | null) => (v === null ? "" : String(v));

/**
 * Number input that keeps whatever the user is typing (including an empty box)
 * and reports valid numbers only. An empty box reports null when `nullable` is set.
 */
export function NumberField({
  label,
  value,
  onChange,
  unit = "m",
  step = 0.05,
  min,
  max,
  hint,
  highlight = false,
  nullable = false,
}: {
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
  unit?: string;
  step?: number;
  min?: number;
  max?: number;
  hint?: string;
  highlight?: boolean;
  nullable?: boolean;
}) {
  const [draft, setDraft] = useState({ text: numberText(value), value });
  // The value was changed from outside (for example filled in from a drawing): show it.
  if (draft.value !== value) setDraft({ text: numberText(value), value });
  const invalid = draft.text === "" && !nullable;

  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-slate-600">{label}</span>
      <span className="relative block">
        <input
          type="number"
          inputMode="decimal"
          step={step}
          min={min}
          max={max}
          value={draft.text}
          aria-invalid={invalid}
          onChange={(e) => {
            const raw = e.target.value;
            if (raw === "") {
              setDraft({ text: "", value: nullable ? null : value });
              if (nullable) onChange(null);
              return;
            }
            const n = Number(raw);
            if (!Number.isFinite(n)) return;
            setDraft({ text: raw, value: n });
            onChange(n);
          }}
          onBlur={() => {
            if (invalid) setDraft({ text: numberText(value), value });
          }}
          className={`${inputClass} pr-9 ${invalid ? "border-red-400!" : highlight ? "border-emerald-500! bg-emerald-50!" : ""}`}
        />
        <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-xs text-slate-400">
          {unit}
        </span>
      </span>
      {hint ? <span className="mt-1 block text-xs text-slate-500">{hint}</span> : null}
    </label>
  );
}

export function Card({ title, action, children, className = "" }: { title?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-lg border border-slate-200 bg-white ${className}`}>
      {title ? (
        <header className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-2.5">
          <h2 className="text-sm font-semibold text-slate-800">{title}</h2>
          {action}
        </header>
      ) : null}
      <div className="p-4">{children}</div>
    </section>
  );
}

export function Notice({ tone = "error", children }: { tone?: "error" | "info" | "warn"; children: ReactNode }) {
  const tones = {
    error: "border-red-200 bg-red-50 text-red-800",
    info: "border-blue-200 bg-blue-50 text-blue-900",
    warn: "border-amber-300 bg-amber-50 text-amber-900",
  };
  return <div className={`rounded-md border px-3 py-2 text-sm ${tones[tone]}`}>{children}</div>;
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
      <p className="text-sm font-medium text-slate-800">{title}</p>
      {children ? <div className="mt-1 text-sm text-slate-500">{children}</div> : null}
    </div>
  );
}
