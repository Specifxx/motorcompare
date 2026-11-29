// How urgent each (product, region) eBay search is (script-side; the direct pass and the shared data layer both use it).
import type { RegionCode } from "@/site";
import { dealsIn, newestIn } from "./data";
import { featuredIn, homeFeaturedIn } from "./featured";
import { popularity, popularNow } from "./ratings";
import type { EbayPrio } from "./ebay";
import type { Product } from "./types";

/** Tier 0: what the home page shows in each region; tier 1: the top of /popular and anything first seen in the last
 *  30 days (after the launch-day catalogue, which was all "first seen" on one day); tier 2: the rest. */
export function ebayPriority(products: Product[], regions: RegionCode[]): (f: Product, r: RegionCode) => EbayPrio {
  const home = new Set<string>();
  const hot = new Set<string>();
  for (const r of regions) {
    const feat = featuredIn(r, products);
    const homeFeat = homeFeaturedIn(r, products);
    for (const f of [...popularNow(r, 8, homeFeat), ...dealsIn(r, 8, homeFeat).map((d) => d.f), ...newestIn(r, 8, homeFeat)]) home.add(`${f.ean}:${r}`);
    for (const f of popularNow(r, 300, feat)) hot.add(`${f.ean}:${r}`);
  }
  const launch = products.reduce((m, f) => (f.first < m ? f.first : m), "9999");
  const recent = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
  const isNew = (f: Product) => f.first > launch && f.first >= recent;
  return (f, r) => ({
    tier: home.has(`${f.ean}:${r}`) ? 0 : hot.has(`${f.ean}:${r}`) || isNew(f) ? 1 : 2,
    score: popularity(f, r),
  });
}
