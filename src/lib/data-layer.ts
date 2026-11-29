// MotorCompare's side of Compare Empire's shared data layer (pure; tests/data-layer.test.ts; DECISIONS.md 2026-11-29).
// The site publishes what it wants searched (data/data-layer/requests.json); the layer fetches each distinct search
// once for every site and publishes eBay's answers; this site applies ITS OWN rules (ebayPick) to them.
// EBAY_SOURCE: "direct" (default) = the old pass, the layer only shadowed; "layer" = rows come from here, and the direct pass
// spends only a small fallback budget on pairs the layer did not answer (all of its own budget when the layer is down). Rollback = direct.
import type { RegionCode } from "@/site";
import { ebayPick, ebaySearchSpec, type EbayItem, type EbayPrio } from "./ebay";
import type { EbayPick, Product } from "./types";

export const LAYER_CACHE = "https://raw.githubusercontent.com/compare-empire/compare-empire-data-layer/cache/v1/ebay";

/** The layer's tiers: 1 daily, 2 every 3 days, 3 weekly, 4 monthly (this site's own intervals, lib/ebay.ts, mapped). */
export type LayerTier = 1 | 2 | 3 | 4;
const LAYER_DAYS: Record<LayerTier, number> = { 1: 1, 2: 3, 3: 7, 4: 30 };

/** Home-page pairs daily, popular/new every 3 days, the rest weekly; a pair whose last search found nothing waits one tier
 *  longer (close to, not the same as, the direct pass's EBAY_EMPTY_RECHECK_DAYS 2/7/21). A pair never searched keeps its own tier. */
export function layerTier(p: EbayPrio, hasRow: boolean, searched = true): LayerTier {
  return Math.min(4, p.tier + 1 + (hasRow || !searched ? 0 : 1)) as LayerTier;
}

export interface LayerRequest {
  market: string;
  q?: string;
  gtin?: string;
  filter: string;
  ctx: string;
  sort: "price";
  limit: number;
  tier: LayerTier;
}

export function layerRequest(f: Product, region: RegionCode, tier: LayerTier): LayerRequest | null {
  const s = ebaySearchSpec(f, region);
  if (!s) return null;
  return { market: s.market, ...(s.q ? { q: s.q } : { gtin: s.gtin! }), filter: s.filter, ctx: s.ctx, sort: s.sort, limit: s.limit, tier };
}

/** The layer's cache key for a request (must equal the layer's own src/requests.ts requestKey). */
export function layerKey(r: Omit<LayerRequest, "tier">): string {
  const what = r.gtin ? `gtin:${r.gtin}` : `q:${(r.q ?? "").trim().toLowerCase().replace(/\s+/g, " ")}`;
  return [r.market, what, r.filter ?? "", r.ctx ?? "", r.sort ?? "", r.limit ?? 25].join("|");
}

/** A cached listing as the layer stores it. */
export interface LayerItem {
  id: string;
  t: string;
  u: string;
  p: string;
  c: string;
  sh?: [string, string];
  loc?: string;
  img?: string;
  cond?: string;
}
export interface LayerEntry {
  at: number;
  tier: number;
  items: LayerItem[];
}
export type LayerMarket = { entries: Record<string, LayerEntry> };

export const toEbayItem = (x: LayerItem): EbayItem => ({
  title: x.t,
  itemWebUrl: x.u,
  price: { value: x.p, currency: x.c },
  ...(x.img ? { image: { imageUrl: x.img } } : {}),
  ...(x.loc ? { itemLocation: { country: x.loc } } : {}),
  ...(x.sh ? { shippingOptions: [{ shippingCost: { value: x.sh[0], currency: x.sh[1] } }] } : {}),
  ...(x.cond ? { condition: x.cond } : {}),
});

/** Is a cached answer young enough to use for this tier (twice its interval)? */
export const fresh = (e: LayerEntry | undefined, tier: LayerTier, now: number): e is LayerEntry => !!e && now - e.at <= LAYER_DAYS[tier] * 2 * 86_400_000;

/** This site's row from the layer's answer: exactly the direct pass's rule (ebayPick, same store reference, same part check). */
export function pickFromLayer(e: LayerEntry, f: Product, region: RegionCode): EbayPick | null {
  const spec = ebaySearchSpec(f, region);
  if (!spec) return null;
  return ebayPick(e.items.map(toEbayItem), f.offers[region] ?? [], region, spec.mustName);
}

export type ShadowVerdict = "same" | "close" | "differs" | "layer-only" | "site-only" | "both-none" | "not-fetched";

/** How the layer's row compares with the one the site shows now (shadow mode). Close = the delivered price within 2%. */
export function compareRows(site: EbayPick | undefined, layer: EbayPick | null | undefined): ShadowVerdict {
  if (layer === undefined) return "not-fetched";
  if (!site && !layer) return "both-none";
  if (!site) return "layer-only";
  if (!layer) return "site-only";
  if (site.u === layer.u && site.p === layer.p) return "same";
  return Math.abs(site.p - layer.p) <= site.p * 0.02 ? "close" : "differs";
}

/** In layer mode the direct pass still searches what the layer did not freshly answer, up to this many calls a day. */
export const LAYER_FALLBACK_CALLS = 500;

/** Share of a market's requested pairs the layer must have answered fresh for the layer to count as healthy. */
export const LAYER_MIN_COVERAGE = 0.8;

/** Did the layer answer recently enough (36 hours), and cover enough, for this site to cut its own eBay calls to the
 *  fallback budget? Anything else falls back to the full budget on its own keys. */
export function layerHealthy(st: { at?: string; ok?: boolean } | null, now: number): boolean {
  if (!st?.ok || !st.at) return false;
  const at = Date.parse(st.at);
  return Number.isFinite(at) && now - at <= 36 * 3_600_000;
}

/** The requests file, packed (v2): one block per marketplace with its shared search settings, then one [search, tier] row per
 *  search, "q:<keywords>" or "g:<barcode>" (45,000 searches fit in ~1.5 MB instead of ~9 MB). The layer unpacks it. */
export type PackedMarkets = Record<string, { filter: string; ctx: string; sort: "price"; limit: number; rows: [string, LayerTier][] }>;

export function packRequests(reqs: LayerRequest[]): PackedMarkets {
  const out: PackedMarkets = {};
  for (const r of reqs) {
    const m = (out[r.market] ??= { filter: r.filter, ctx: r.ctx, sort: r.sort, limit: r.limit, rows: [] });
    // One marketplace has one region here, so its filter and location are shared; a request that differs is a bug.
    if (m.filter !== r.filter || m.ctx !== r.ctx) throw new Error(`requests for ${r.market} disagree on filter or location`);
    m.rows.push([r.q ? `q:${r.q}` : `g:${r.gtin}`, r.tier]);
  }
  return out;
}
