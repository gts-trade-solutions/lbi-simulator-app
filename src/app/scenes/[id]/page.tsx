"use client";

import dynamic from "next/dynamic";
import { useParams } from "next/navigation";

// The editor uses the map and canvas APIs, which only exist in the browser.
const SceneEditor = dynamic(() => import("@/components/SceneEditor").then((m) => m.SceneEditor), {
  ssr: false,
  loading: () => <p className="p-6 text-sm text-slate-500">Loading the location editor…</p>,
});

export default function ScenePage() {
  const { id } = useParams<{ id: string }>();
  return <SceneEditor key={id} sceneId={id} />;
}
