import type { Metadata } from "next";
import { CompareLanding } from "@/components/CompareLanding";
import { compareMetadata, loadComparePage } from "@/lib/compare-pages";

export function generateMetadata(): Metadata {
  const { title, description } = compareMetadata("compare-car-parts-prices");
  return { title, description, alternates: { canonical: "/compare-car-parts-prices" } };
}

export default function CompareCarPartsPrices() {
  return <CompareLanding page={loadComparePage("compare-car-parts-prices")} />;
}
