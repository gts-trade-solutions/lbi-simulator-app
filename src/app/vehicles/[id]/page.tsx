"use client";

import { useParams } from "next/navigation";
import { VehicleEditor } from "@/components/VehicleEditor";

export default function VehiclePage() {
  const { id } = useParams<{ id: string }>();
  return <VehicleEditor key={id} vehicleId={id} />;
}
