import type { Metadata } from "next";
import { CompareLanding } from "@/components/CompareLanding";
import { compareMetadata, loadComparePage } from "@/lib/compare-pages";

export function generateMetadata(): Metadata {
  const { title, description } = compareMetadata("compare-engine-oil-prices");
  return { title, description, alternates: { canonical: "/compare-engine-oil-prices" } };
}

export default function CompareEngineOilPrices() {
  return <CompareLanding page={loadComparePage("compare-engine-oil-prices")} />;
}
