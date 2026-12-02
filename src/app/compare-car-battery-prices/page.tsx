import type { Metadata } from "next";
import { CompareLanding } from "@/components/CompareLanding";
import { compareMetadata, loadComparePage } from "@/lib/compare-pages";

export function generateMetadata(): Metadata {
  const { title, description } = compareMetadata("compare-car-battery-prices");
  return { title, description, alternates: { canonical: "/compare-car-battery-prices" } };
}

export default function CompareCarBatteryPrices() {
  return <CompareLanding page={loadComparePage("compare-car-battery-prices")} />;
}
