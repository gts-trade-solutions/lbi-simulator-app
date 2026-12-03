"use client";

import { useCallback, useState } from "react";

interface History<T> {
  present: T;
  past: T[];
  future: T[];
  /** When the present value was set, to group a run of quick changes into one step. */
  stamp: number;
}

/** Changes closer together than this are one undo step: a drag is a stream of small changes. */
const GROUP_MS = 200;
const MAX_STEPS = 100;

/**
 * State with undo and redo. `set` works like a normal state setter; `reset` replaces the value
 * and forgets the history (used when data is loaded).
 */
export function useHistoryState<T>(initial: T) {
  const [history, setHistory] = useState<History<T>>({ present: initial, past: [], future: [], stamp: 0 });

  const set = useCallback((next: T | ((current: T) => T)) => {
    setHistory((h) => {
      const value = typeof next === "function" ? (next as (current: T) => T)(h.present) : next;
      if (value === h.present) return h;
      const now = performance.now();
      const grouped = h.past.length > 0 && now - h.stamp < GROUP_MS;
      return { present: value, past: grouped ? h.past : [...h.past, h.present].slice(-MAX_STEPS), future: [], stamp: now };
    });
  }, []);

  const reset = useCallback((value: T) => setHistory({ present: value, past: [], future: [], stamp: 0 }), []);

  const undo = useCallback(() => {
    setHistory((h) => (h.past.length ? { present: h.past[h.past.length - 1], past: h.past.slice(0, -1), future: [h.present, ...h.future], stamp: 0 } : h));
  }, []);

  const redo = useCallback(() => {
    setHistory((h) => (h.future.length ? { present: h.future[0], past: [...h.past, h.present], future: h.future.slice(1), stamp: 0 } : h));
  }, []);

  return { value: history.present, set, reset, undo, redo, canUndo: history.past.length > 0, canRedo: history.future.length > 0 };
}
