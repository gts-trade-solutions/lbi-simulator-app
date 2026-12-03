"use client";

import { useEffect, useRef, useState } from "react";
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui";

export interface ConfirmOptions {
  title: string;
  /** What will happen, and whether it can be undone. */
  message: string;
  /** Label of the button that goes ahead, naming the action: "Delete project", "Reset settings". */
  confirmLabel: string;
  /** Red button and warning icon, for actions that lose work. On by default. */
  danger?: boolean;
}

let show: ((options: ConfirmOptions) => Promise<boolean>) | null = null;

/** Ask the user to confirm an action in a dialog over the page. Resolves to true if they go ahead. */
export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  // The host is mounted in the root layout; the browser's own box is only a safety net.
  return show ? show(options) : Promise.resolve(window.confirm(`${options.title}\n\n${options.message}`));
}

/** Renders the dialog for `confirmDialog`. Mounted once, in the root layout. */
export function ConfirmHost() {
  const [request, setRequest] = useState<{ options: ConfirmOptions; resolve: (ok: boolean) => void } | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    show = (options) =>
      new Promise<boolean>((resolve) => {
        returnFocusRef.current = document.activeElement as HTMLElement | null;
        setRequest({ options, resolve });
      });
    return () => {
      show = null;
    };
  }, []);

  // Start on Cancel, so pressing Enter by reflex does not go ahead.
  useEffect(() => {
    if (request) cancelRef.current?.focus();
  }, [request]);

  if (!request) return null;
  const { options, resolve } = request;
  const danger = options.danger ?? true;
  const close = (ok: boolean) => {
    setRequest(null);
    resolve(ok);
    returnFocusRef.current?.focus?.();
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close(false);
      }}
      onKeyDown={(e) => {
        // Keep page shortcuts (space to play, Delete, Escape) from acting behind the dialog.
        e.stopPropagation();
        if (e.key === "Escape") close(false);
        if (e.key === "Tab") {
          // Two buttons: keep the focus moving between them.
          e.preventDefault();
          (document.activeElement === cancelRef.current ? confirmRef : cancelRef).current?.focus();
        }
      }}
    >
      <div role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-message" className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl">
        <div className="flex gap-3">
          {danger ? (
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-700">
              <TriangleAlert size={20} />
            </span>
          ) : null}
          <div>
            <h2 id="confirm-title" className="text-base font-semibold text-slate-900">
              {options.title}
            </h2>
            <p id="confirm-message" className="mt-1 text-sm text-slate-600">
              {options.message}
            </p>
          </div>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button ref={cancelRef} onClick={() => close(false)}>
            Cancel
          </Button>
          <Button
            ref={confirmRef}
            variant={danger ? "danger" : "primary"}
            className={danger ? "border-red-600! bg-red-600! text-white! hover:bg-red-700!" : ""}
            onClick={() => close(true)}
          >
            {options.confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
