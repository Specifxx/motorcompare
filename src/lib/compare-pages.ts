// "Compare [thing] prices" landing pages (SEO, 2026-12-02, following DexCompare's
// /<region>/compare-pokemon-card-prices): one static page per head keyword and per
// category, every product from the site's own data only. No invented prices, counts,
// volumes or testimonials; the "Popular now" rows are the site's own
// most-viewed/most-stocked ranking, never a search-volume claim (lib/home-demand.ts).
// The engine-oil page compares bottled engine oil by grade only: the oil category
// also lists oil hardware (coolers, dipsticks, drain plugs), which stays on the
// /oil hub. The site serves six regions (US, UK, CA, AU, NZ, EU), default US, so
// these pages are region-less with one block per region, as on /deals and /popular.
import { CAT_BY_KEY, REGIONS, REGION_BY_CODE, type CatKey, type RegionCode } from "@/site";
import { bestIn, dealsIn, getProducts, productsOfCat, storeName } from "./data";
import { money } from "./format";
import { rankProducts } from "./home-demand";
import type { Product } from "./types";

export type CompareScope = { kind: "all" } | { kind: "cat"; cat: CatKey } | { kind: "oil" };

export interface ComparePageDef {
  slug: string;
  /** H1 and metadata title (the layout appends " | MotorCompare"). */
  h1: string;
  /** The phrase as people type it, for copy. */
  keyword: string;
  /** Singular, for the "cheapest ..." FAQ. */
  singular: string;
  scope: CompareScope;
  /** One sentence about what is compared, from the site's own category copy where possible. */
  about: string;
  /** Extra page-specific Q&A. */
  extraFaq: [string, string] | null;
}

export const COMPARE_PAGES: ComparePageDef[] = [
  {
    slug: "compare-car-parts-prices",
    h1: "Compare car parts prices",
    keyword: "car parts",
    singular: "car part",
    scope: { kind: "all" },
    about: "Engine oil, batteries, wiper blades, globes, filters, spark plugs, brakes, fluids and more, compared across real parts stores.",
    extraFaq: null,
  },
  {
    slug: "compare-engine-oil-prices",
    h1: "Compare engine oil prices",
    keyword: "engine oils",
    singular: "engine oil",
    scope: { kind: "oil" },
    about: CAT_BY_KEY.oil.about,
    extraFaq: [
      "What about oil coolers, dipsticks and other oil parts?",
      "The engine oil hub (/oil) also lists oil hardware such as coolers and dipsticks. This page compares bottled engine oil by grade and size.",
    ],
  },
  {
    slug: "compare-car-battery-prices",
    h1: "Compare car battery prices",
    keyword: "car batteries",
    singular: "car battery",
    scope: { kind: "cat", cat: "batteries" },
    about: CAT_BY_KEY.batteries.about,
    extraFaq: ["How do I know a battery fits my car?", CAT_BY_KEY.batteries.fit],
  },
];

export const COMPARE_PAGE_BY_SLUG = Object.fromEntries(COMPARE_PAGES.map((p) => [p.slug, p])) as Record<string, ComparePageDef>;

/** Bottled engine oil: an oil-category product whose name states a grade (5W-30, 0W-20). */
export const OIL_GRADE = /\b\d{1,2}W-\d{2}\b/i;
export const isEngineOil = (f: Product): boolean => f.cat === "oil" && OIL_GRADE.test(f.name);

/** The products a page compares. */
export function compareProducts(scope: CompareScope): Product[] {
  if (scope.kind === "all") return getProducts();
  if (scope.kind === "cat") return productsOfCat(scope.cat);
  return productsOfCat("oil").filter(isEngineOil);
}

export interface CompareStats {
  total: number;
  stores: number;
  /** Products with at least one in-stock offer, per region. */
  inStockByRegion: Partial<Record<RegionCode, number>>;
  /** Regions with at least one in-stock product, in REGIONS order. */
  regions: RegionCode[];
  /** Cheapest in-stock product in the US, for the FAQ. */
  cheapestUS: { product: Product; price: number; store: string } | null;
}

const inStock = (f: Product, region: RegionCode) => (f.offers[region] ?? []).some((o) => o.st === "in");

export function compareStats(products: Product[]): CompareStats {
  const stores = new Set<string>();
  for (const f of products) for (const o of Object.values(f.offers)) for (const x of o ?? []) stores.add(x.s);
  const inStockByRegion: Partial<Record<RegionCode, number>> = {};
  for (const r of REGIONS) {
    const n = products.filter((f) => inStock(f, r.code)).length;
    if (n > 0) inStockByRegion[r.code] = n;
  }
  let cheapestUS: CompareStats["cheapestUS"] = null;
  for (const f of products) {
    const open = (f.offers.US ?? []).filter((o) => o.st === "in");
    if (!open.length) continue;
    const low = open.reduce((a, b) => (b.p < a.p ? b : a));
    if (!cheapestUS || low.p < cheapestUS.price) cheapestUS = { product: f, price: low.p, store: low.s };
  }
  return { total: products.length, stores: stores.size, inStockByRegion, regions: REGIONS.map((r) => r.code).filter((c) => inStockByRegion[c]), cheapestUS };
}

export interface CompareRegionSection {
  region: RegionCode;
  popular: Product[];
  deals: Product[];
  dearest: Product[];
}

/** One region's rows: most-viewed/most-stocked first, biggest savings, highest-priced in stock. Empty rows are left out by the caller. */
export function compareRegionSection(products: Product[], region: RegionCode): CompareRegionSection {
  const inRegion = products.filter((f) => inStock(f, region));
  const popular = rankProducts(inRegion, region).slice(0, 8);
  const deals = dealsIn(region, 10_000, products)
    .map((d) => d.f)
    .slice(0, 8);
  const dearest = inRegion
    .map((f) => ({ f, best: bestIn(f, region) }))
    .filter((x): x is { f: Product; best: NonNullable<ReturnType<typeof bestIn>> } => !!x.best && x.best.offer.st === "in")
    .sort((a, b) => b.best.offer.p - a.best.offer.p || a.f.name.localeCompare(b.f.name))
    .slice(0, 8)
    .map((x) => x.f);
  return { region, popular, deals, dearest };
}

export interface ComparePageData {
  def: ComparePageDef;
  products: Product[];
  stats: CompareStats;
  sections: CompareRegionSection[];
  /** The other compare pages, for the "compare by part" row. */
  siblings: ComparePageDef[];
  faq: [string, string][];
}

export function loadComparePage(slug: string): ComparePageData {
  const def = COMPARE_PAGE_BY_SLUG[slug];
  if (!def) throw new Error(`unknown compare page: ${slug}`);
  const products = compareProducts(def.scope);
  const stats = compareStats(products);
  const sections = stats.regions.map((r) => compareRegionSection(products, r));
  const faq: [string, string][] = [
    [
      `How many ${def.keyword} does MotorCompare compare?`,
      `${stats.total.toLocaleString("en-US")} ${def.keyword} across ${stats.stores} real stores, matched by brand and part number, so the same part at different shops is one comparison.`,
    ],
    ...(stats.cheapestUS
      ? ([
          [
            `What is the cheapest ${def.singular} in stock today?`,
            `In the US, the cheapest in-stock ${def.singular} at the latest price check is ${stats.cheapestUS.product.name} from ${money(stats.cheapestUS.price, "US")} at ${storeName(stats.cheapestUS.store)}. Prices change with each weekly price check.`,
          ],
        ] as [string, string][])
      : []),
    [
      "How often are prices updated?",
      "Prices are re-checked every Monday by the weekly import. A product's page shows the cheapest in-stock price from that check.",
    ],
    [
      `Does MotorCompare sell ${def.keyword}?`,
      `No. MotorCompare compares prices at real parts stores and links to the store to buy; it never takes payment.`,
    ],
    ...(def.extraFaq ? [def.extraFaq] : []),
  ];
  return { def, products, stats, sections, siblings: COMPARE_PAGES.filter((p) => p.slug !== slug), faq };
}

/** Metadata title (layout appends " | MotorCompare") and description, both length-checked in tests/compare-pages.test.ts. */
export function compareMetadata(slug: string): { title: string; description: string } {
  const { def, stats } = loadComparePage(slug);
  return {
    title: def.h1,
    description: `Compare ${stats.total.toLocaleString("en-US")} ${def.keyword} across ${stats.stores} real stores. Cheapest in-stock price first, matched by part number, updated weekly.`,
  };
}

/** The compare pages a page links to in its "compare by part" row, with live counts. Only pages that exist are linked. */
export function comparePartLinks(): { name: string; href: string; n: number }[] {
  return [
    { name: "Car parts", href: "/compare-car-parts-prices", n: getProducts().length },
    { name: "Engine oil", href: "/compare-engine-oil-prices", n: compareProducts({ kind: "oil" }).length },
    { name: "Car batteries", href: "/compare-car-battery-prices", n: productsOfCat("batteries").length },
  ].filter((x) => x.n > 0);
}

/** A region's "in ..." phrase, for copy. */
export const regionPhrase = (code: RegionCode): string => REGION_BY_CODE[code].phrase;
