// Pure eBay rules (tests/ebay.test.ts). eBay rows are labelled ads, pinned
// above the stores, never counted as a store and never the "best price".
import { REGION_BY_CODE, type RegionCode } from "@/site";
import { median } from "./merge";
import { partNoOf } from "./partno";
import { readTitle } from "./title";
import type { EbayPick, Product, Offer } from "./types";

export interface EbayItem {
  title: string;
  itemWebUrl: string;
  price?: { value: string; currency: string };
  image?: { imageUrl: string };
  itemLocation?: { country?: string };
  shippingOptions?: { shippingCost?: { value?: string; currency?: string } }[];
  condition?: string;
}

/** EU countries: an EU buyer's eBay row may come from a seller in any of them (no customs). */
export const EU_COUNTRIES: ReadonlySet<string> = new Set(["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE"]);

/** No home country for fragrance (it is bottled everywhere): only local sellers are kept. */
export const HOME_COUNTRY: string | null = null;

/** eBay's two-letter country code for a region (the UK is GB on eBay). */
export const EBAY_COUNTRY: Partial<Record<RegionCode, string>> = { US: "US", UK: "GB", CA: "CA", AU: "AU", EU: "DE" };

/**
 * Is a seller local to the region? Visitor feedback (WargameCompare, 2026-10-31): overseas sellers' postage made eBay rows
 * "a lot of wasted clicks", so a region's row comes only from a seller in its own country (any EU country for the EU).
 * A listing that gives no location passes: the search itself asked for local sellers.
 */
export function localSeller(region: RegionCode, country: string | undefined): boolean {
  if (!country) return true;
  if (HOME_COUNTRY && country === HOME_COUNTRY) return true;
  return region === "EU" ? EU_COUNTRIES.has(country) : country === EBAY_COUNTRY[region];
}

/** The postage eBay states for the listing, in minor units, or null when it states none (calculated) or in another currency. */
export function statedPostage(it: EbayItem, currency: string, minor: number): number | null {
  const c = it.shippingOptions?.[0]?.shippingCost;
  if (!c || c.value == null || (c.currency && c.currency !== currency)) return null;
  const n = Math.round(Number(c.value) * minor);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** May a stored row be shown? Only one with its postage known (rows from before 2026-10-31 have none). */
export const ebayRowShown = (pick: EbayPick | undefined): pick is EbayPick => !!pick && pick.sh != null;

// Counterfeit designer fragrance overwhelmingly ships from these; a genuine
// bottle from a real seller is listed from the buyer's own country.
const BOOTLEG_ORIGINS = new Set(["CN", "HK"]);

/**
 * The cheapest believable listing: new, from outside the counterfeit origins, a
 * title that is still one product (no tester, bundle, short-dated stock),
 * in the region's currency, and within 60%–300% of the stores' median; from a
 * seller in the region (localSeller) with postage eBay states, priced delivered. No
 * store reference, no eBay row (family rule).
 */
export function ebayPick(items: EbayItem[], storeOffers: Offer[], region: RegionCode, mustName?: { brand: string; pn: string }): EbayPick | null {
  if (!storeOffers.length) return null;
  const ref = median(storeOffers.map((o) => o.p));
  const cur = REGION_BY_CODE[region].currency;
  const minor = 100;
  let best: EbayPick | null = null;
  for (const it of items) {
    if (!it.price || it.price.currency !== cur) continue;
    if (it.itemLocation?.country && BOOTLEG_ORIGINS.has(it.itemLocation.country)) continue;
    if (!localSeller(region, it.itemLocation?.country)) continue;
    const sh = statedPostage(it, cur, minor);
    if (sh == null) continue;
    if ("refused" in readTitle(it.title)) continue;
    // Found by keywords, not a barcode: the title must name the brand and the exact part number.
    if (mustName && !namesPart(it.title, mustName.brand, mustName.pn)) continue;
    const p = Math.round(Number(it.price.value) * minor);
    if (!(p > 0) || p < ref * 0.6 || p > ref * 3) continue;
    // The row shows the DELIVERED price, and the cheapest delivered wins.
    if (!best || p + sh < best.p) best = { p: p + sh, sh, u: it.itemWebUrl.split("?")[0], t: it.title.slice(0, 120), img: it.image?.imageUrl ?? null };
  }
  return best;
}

/** Does a title name this brand and this exact part number (Z386 matches "Z386" and "Z-386", never "Z386A")? */
export function namesPart(title: string, brand: string, pn: string): boolean {
  const flat = title.toUpperCase().replace(/[^A-Z0-9 ]+/g, "");
  const tokens = title.toUpperCase().split(/[^A-Z0-9-]+/).map((t) => t.replace(/-/g, ""));
  const b = brand.toUpperCase().replace(/[^A-Z0-9]+/g, "");
  return flat.replace(/ /g, "").includes(b) && tokens.includes(pn);
}

/** How a (product, region) pair ranks for eBay: tier 0 is on the home page,
 *  1 is popular or new, 2 is everything else; score breaks ties (higher first). */
export interface EbayPrio {
  tier: 0 | 1 | 2;
  score: number;
}

/** Days before a pair with an eBay row is searched again, by tier (owner,
 *  2026-10-30: front-page, popular and recent products first and most often;
 *  2026-11-01: the rest weekly, so the calls reach every product). */
export const EBAY_REFRESH_DAYS = [1, 3, 7] as const;

/** Days before a pair whose last search found nothing is searched again, by
 *  tier. A barcode with no local listing rarely gains one within days, so those
 *  calls wait longer and go to products never searched (owner, 2026-11-01:
 *  coverage, so every product has an eBay price where eBay sells it). */
export const EBAY_EMPTY_RECHECK_DAYS = [2, 7, 21] as const;

/** The region searched first when everything else ties (owner, 2026-11-01: "prioritise the US"). */
export const EBAY_FIRST_REGION: RegionCode = "US";

/** The share of a day's calls each market is guaranteed (owner, 2026-11-10: the US 40% and Australia 30% (the market with the most
 *  stores and products), the rest spread for coverage). A market with nothing due hands its share back to the others, so no call is wasted. */
export const EBAY_REGION_SHARE: Partial<Record<RegionCode, number>> = { US: 0.4, AU: 0.3, UK: 0.15, CA: 0.1, NZ: 0.025, EU: 0.025 };

const dayDiff = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

/**
 * Which (product, region) pairs to search today, among pairs where stores sell
 * the product. Due pairs first (never checked, or older than their interval:
 * EBAY_REFRESH_DAYS when the last search found a listing, EBAY_EMPTY_RECHECK_DAYS
 * when it found none), by tier, never-searched first (coverage), US before other
 * regions, then oldest check, then score; budget left over goes to pairs not yet due, oldest
 * first, so no call of the day is wasted. Without `prio` every pair is tier 2,
 * scored by its store count; without `hasRow` every pair counts as found.
 */
export function planEbay(
  products: Product[],
  checked: Record<string, string>,
  regions: RegionCode[],
  budget: number,
  prio?: (f: Product, region: RegionCode) => EbayPrio,
  today?: string,
  hasRow?: (ean: string, region: RegionCode) => boolean,
  /** Only these pairs are searched (owner, 2026-11-06: products of about US$20 or more, lib/featured.ts). */
  eligible?: (f: Product, region: RegionCode) => boolean,
  /** Guaranteed fraction of the budget per region (EBAY_REGION_SHARE); unused share goes back to the rest in priority order. */
  shares?: Partial<Record<RegionCode, number>>,
): { f: Product; region: RegionCode }[] {
  const pairs: { f: Product; region: RegionCode; at: string; due: boolean; tier: number; score: number; first: number }[] = [];
  for (const f of products) {
    for (const region of regions) {
      const offers = f.offers[region];
      if (!offers?.length) continue;
      if (eligible && !eligible(f, region)) continue;
      const { tier, score } = prio ? prio(f, region) : { tier: 2 as const, score: offers.length };
      const at = checked[`${f.ean}:${region}`] ?? "";
      const every = !hasRow || hasRow(f.ean, region) ? EBAY_REFRESH_DAYS[tier] : EBAY_EMPTY_RECHECK_DAYS[tier];
      const due = !at || !today || dayDiff(at, today) >= every;
      pairs.push({ f, region, at, due, tier, score, first: region === EBAY_FIRST_REGION ? 0 : 1 });
    }
  }
  const ordered = pairs.sort(
    (a, b) =>
      Number(b.due) - Number(a.due) ||
      (a.due ? a.tier - b.tier || Number(!!a.at) - Number(!!b.at) || a.first - b.first : 0) ||
      a.at.localeCompare(b.at) ||
      a.tier - b.tier ||
      a.first - b.first ||
      b.score - a.score ||
      a.f.ean.localeCompare(b.f.ean) ||
      a.region.localeCompare(b.region),
  );
  const n = Math.max(0, budget);
  if (!shares) return ordered.slice(0, n).map(({ f, region }) => ({ f, region }));
  // Each region first takes its guaranteed share of the best-ordered DUE pairs; what is left goes to anyone, in order.
  const picked = new Set<(typeof ordered)[number]>();
  for (const region of regions) {
    const quota = Math.floor(n * (shares[region] ?? 0));
    let got = 0;
    for (const p of ordered) {
      if (got >= quota) break;
      if (p.region === region && p.due) {
        picked.add(p);
        got++;
      }
    }
  }
  for (const p of ordered) {
    if (picked.size >= n) break;
    picked.add(p);
  }
  return ordered.filter((p) => picked.has(p)).slice(0, n).map(({ f, region }) => ({ f, region }));
}

/** eBay's call quota resets at midnight Pacific time: the day calls count against. */
export function ebayQuotaDay(d: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

/** Each region's eBay marketplace, delivery country and a central postcode, so eBay quotes real postage (local sellers only:
 *  visitor feedback, WargameCompare 2026-10-31; owner, the same day). */
export const EBAY_MARKET: Partial<Record<RegionCode, { id: string; country: string; zip: string }>> = {
  US: { id: "EBAY_US", country: "US", zip: "64101" },
  UK: { id: "EBAY_GB", country: "GB", zip: "B1 1AA" },
  CA: { id: "EBAY_CA", country: "CA", zip: "M5V 2T6" },
  AU: { id: "EBAY_AU", country: "AU", zip: "2000" },
  EU: { id: "EBAY_DE", country: "DE", zip: "60311" },
};

/** The one Browse search for a (product, region): the direct import and the shared data layer ask exactly the same thing.
 *  A part key (lib/partno.ts) is searched by brand + part number, and a title must carry both (ebayPick's `mustName`). */
export interface EbaySearchSpec {
  market: string;
  q?: string;
  gtin?: string;
  filter: string;
  ctx: string;
  sort: "price";
  limit: number;
  mustName?: { brand: string; pn: string };
}

export function ebaySearchSpec(f: Pick<Product, "ean" | "brand">, region: RegionCode): EbaySearchSpec | null {
  const m = EBAY_MARKET[region];
  if (!m) return null;
  const pn = partNoOf(f.ean);
  return {
    market: m.id,
    ...(pn ? { q: `${f.brand} ${pn}` } : { gtin: f.ean }),
    filter: `buyingOptions:{FIXED_PRICE},conditionIds:{1000},deliveryCountry:${m.country},priceCurrency:${REGION_BY_CODE[region].currency}`,
    ctx: `country=${m.country},zip=${m.zip}`,
    sort: "price",
    limit: 25,
    mustName: pn ? { brand: f.brand, pn } : undefined,
  };
}
