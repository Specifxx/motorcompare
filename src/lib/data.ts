// The committed data under data/public, read at build and, for a product page
// outside the prebuilt top 500, once on its first visit (DECISIONS.md 2026-11-06);
// after that a visit is a static file from Vercel's CDN, never a database read.
import fs from "node:fs";
import path from "node:path";
import { CATEGORIES, REGIONS, type CatKey, type RegionCode } from "@/site";
import { STORE_BY_ID } from "@/content/stores";
import { ebayRowShown } from "./ebay";
import { lowestOrderable } from "./history";
import type { EbayData, History, Meta, Offer, Product } from "./types";
import { unpackProducts } from "./products-file";
import { partNoOf } from "./partno";
import { applyAudit, type AuditFile } from "./link-audit";
import { deliveryFor, MAX_SMALL_ORDER_FEE, type ShippingData } from "./shipping";
import type { PartnerPricesFile } from "./partner-feed";
import type { PromoData } from "./promos";
import { allNotes, NOTES, type NoteInfo, type NotesFile, type Pyramid } from "./notes";
import { codeSlug, FIT_CAT_KEYS } from "./fit-codes";
import { partCode } from "./title";

// SC_DATA_DIR points local development and tests at a fixture; production
// always reads the committed files.
const DIR = path.resolve(process.cwd(), process.env.SC_DATA_DIR || "data/public");
const memo = new Map<string, unknown>();
function load<T>(file: string, fallback: T): T {
  if (memo.has(file)) return memo.get(file) as T;
  let v: T = fallback;
  try {
    v = JSON.parse(fs.readFileSync(path.join(DIR, file), "utf8")) as T;
  } catch {}
  memo.set(file, v);
  return v;
}

/** Built once per build process and reused by every page: with tens of
 *  thousands of products, a per-page scan of the catalogue (or of the brand
 *  list) makes the daily build quadratic. */
function once<T>(key: string, build: () => T): T {
  if (!memo.has(key)) memo.set(key, build());
  return memo.get(key) as T;
}

/** The link audit (scripts/verify-links.ts): offers whose buy link no longer points at what we matched are left out, a dead checkout link falls back to the product page. */
export const getLinkAudit = (): AuditFile | null => load<AuditFile | null>("link-audit.json", null);
export const getProducts = (): Product[] =>
  once("products", () => applyAudit(unpackProducts(load<Parameters<typeof unpackProducts>[0]>("products.json", null)), getLinkAudit()).filter((f) => f.offers && Object.values(f.offers).some((o) => o?.length))
    // One page per slug: a file that holds a slug twice (the import's merge no longer writes one) keeps the first.
    .filter(function (this: Set<string>, f) { return !this.has(f.slug) && !!this.add(f.slug); }, new Set<string>()));
export const getMeta = (): Meta | null => load<Meta | null>("meta.json", null);
export const getHistory = (): History => load<History>("history.json", {});
// Rows from before 2026-10-31 carry no postage (the search took any seller anywhere): not shown (lib/ebay.ts ebayRowShown).
let ebayShown: EbayData | null = null;
export const getEbay = (): EbayData => {
  if (ebayShown) return ebayShown;
  const out: EbayData = {};
  for (const [ean, by] of Object.entries(load<EbayData>("ebay.json", {}))) {
    const kept = Object.fromEntries(Object.entries(by).filter(([, pick]) => ebayRowShown(pick)));
    if (Object.keys(kept).length) out[ean] = kept;
  }
  return (ebayShown = out);
};
/** Weekly delivery quotes per store (scripts/shipping.ts; lib/shipping.ts). */
export const getPartnerPrices = (): PartnerPricesFile | null => load<PartnerPricesFile | null>("partners.json", null);
export const getShipping = (): ShippingData =>
  once("shipping", () => Object.fromEntries(Object.entries(load<ShippingData>("shipping.json", {})).filter(([, q]) => q.fee <= MAX_SMALL_ORDER_FEE)));

/** Multi-buys and free gifts each store's own cart applied (scripts/promos.ts; lib/promos.ts). */
export const getPromos = (): PromoData => load<PromoData>("promos.json", {});

export function getProduct(slug: string): Product | undefined {
  return once("bySlug", () => new Map(getProducts().map((f) => [f.slug, f]))).get(slug);
}

/** A fresh array each call: callers sort it. */
export function productsOfCat(cat: CatKey): Product[] {
  return [...(once("byCat", () => {
    const m = new Map<CatKey, Product[]>();
    for (const f of getProducts()) m.set(f.cat, [...(m.get(f.cat) ?? []), f]);
    return m;
  }).get(cat) ?? [])];
}

export function productsOfBrand(b: string): Product[] {
  return [...(once("byBrand", () => {
    const m = new Map<string, Product[]>();
    for (const f of getProducts()) if (f.b) m.set(f.b, [...(m.get(f.b) ?? []), f]);
    return m;
  }).get(b) ?? [])];
}

/**
 * The same product in other sizes and shades: same brand, same name once the
 * size, the shade in brackets and a shade number are taken out ("TIRTIR Mask
 * Fit Red Cushion 18g (21N Ivory)" and "… (23N Sand)"). Each has its own
 * barcode and page; this only links them. A mini or a refill names itself and
 * stays apart.
 */
export function familyKey(f: Product): string {
  let n = f.name.toLowerCase();
  if (f.brand) n = n.replace(f.brand.toLowerCase(), " ");
  // Brackets inside brackets ("(I want EGT's / V-BAND(GARRETT G25 (2.25" Inlet))/50 …)"): peel from the inside out.
  for (let i = 0; i < 5 && /\([^()]*\)/.test(n); i++) n = n.replace(/\([^()]*\)/g, " ");
  return `${f.b}|${n
    .replace(/\d+(?:[.,]\d+)?\s?(?:ml|g|fl\.?\s?oz|oz|sheets?|pcs|pads?|patches|ea)\b/g, " ")
    // a part's own length or volume ("Length: 0.84m", "600mm", "5L") tells variants apart, it is not a different part
    .replace(/\blength:?\s*\d+(?:[.,]\d+)?\s?(?:m|mm|cm|ft|in)?\b/g, " ")
    .replace(/(?<![\w.])\d+(?:[.,]\d+)?\s?(?:mm|cm|m|l|lt|ltr|litres?|liters?)\b/g, " ")
    .replace(/#\s?[\w-]+/g, " ")
    .replace(/\bno\.?\s?\d+\w*/g, " ")
    .replace(/\s[-–]\s*\d+\w*(?:\s[\w']+){0,3}$/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()}`;
}

/** The products of a list that are one family, grouped: the first of each family leads, with how many options and the lowest
 *  price in `region` (2026-11-10: eleven Haltech thermocouple lengths filled a screen). A product alone is its own group. */
export function groupFamilies(list: Product[], region: RegionCode): { lead: Product; n: number; from: number | null }[] {
  const groups = new Map<string, { lead: Product; n: number; from: number | null }>();
  for (const f of list) {
    const k = f.b ? familyKey(f) : `solo|${f.ean}`;
    const low = bestIn(f, region)?.offer.p ?? null;
    const g = groups.get(k);
    if (!g) groups.set(k, { lead: f, n: 1, from: low });
    else {
      g.n += 1;
      if (low != null && (g.from == null || low < g.from)) g.from = low;
    }
  }
  return [...groups.values()];
}

export function variantsOf(f: Product): Product[] {
  if (!f.b) return [];
  const fam = once("families", () => {
    const m = new Map<string, Product[]>();
    for (const x of getProducts()) {
      if (!x.b) continue;
      const k = familyKey(x);
      m.set(k, [...(m.get(k) ?? []), x]);
    }
    return m;
  });
  return (fam.get(familyKey(f)) ?? []).filter((x) => x.ean !== f.ean);
}

/** Part numbers that are close kin (2026-11-10): the same brand with a number that extends or shortens this one by up to three
 *  characters (Ryco Z418 and Z418ST), or any product that lists one of the same OE numbers. Never a fitment claim. */
export function relatedParts(f: Product, max = 8): Product[] {
  const pn = partNoOf(f.ean);
  const oe = new Set(f.oe ?? []);
  const out: Product[] = [];
  for (const x of getProducts()) {
    if (x.ean === f.ean) continue;
    const xp = partNoOf(x.ean);
    const stem = !!pn && !!xp && x.b === f.b && pn.length >= 4 && xp.length >= 4 && (xp.startsWith(pn) || pn.startsWith(xp)) && Math.abs(xp.length - pn.length) <= 3;
    const sharedOe = oe.size > 0 && (x.oe ?? []).some((n) => oe.has(n));
    if (stem || sharedOe) out.push(x);
  }
  return out.sort((a, b) => storeCount(b) - storeCount(a)).slice(0, max);
}

/** What tells a variant apart on its chip: the shade or pack in brackets, else its size. */
export function variantLabel(f: Product): string {
  const inBrackets = [...f.name.matchAll(/\(([^()]*)\)/g)].map((m) => m[1].trim()).filter((x) => x && !/^\d+(?:[.,]\d+)?\s?(?:ml|g|oz|fl oz)$/i.test(x));
  const shade = inBrackets.join(" · ") || f.name.match(/(?:#\s?[\w-]+|\bNo\.?\s?\d+\w*)/i)?.[0] || "";
  return [shade, f.size].filter(Boolean).join(" · ") || f.name;
}

/** Regions where this product has at least one offer, in REGIONS order. */
export function regionsOf(f: Product): RegionCode[] {
  return REGIONS.map((r) => r.code).filter((c) => f.offers[c]?.length);
}

export interface Best {
  region: RegionCode;
  offer: Offer;
  stores: number;
}

export function bestIn(f: Product, region: RegionCode): Best | null {
  const offers = f.offers[region];
  const o = lowestOrderable(offers);
  return o ? { region, offer: o, stores: offers!.length } : null;
}

/** How many distinct stores carry the product anywhere. */
export function storeCount(f: Product): number {
  return new Set(Object.values(f.offers).flatMap((o) => (o ?? []).map((x) => x.s))).size;
}

/** The gap between the cheapest and the dearest orderable store in a region,
 *  as a share of the dearest: "save up to 31%". Only with 2+ orderable stores. */export function spreadIn(f: Product, region: RegionCode): number | null {
  const orderable = (f.offers[region] ?? []).filter((o) => o.st !== "out");
  if (orderable.length < 2) return null;
  const lo = Math.min(...orderable.map((o) => o.p));
  const hi = Math.max(...orderable.map((o) => o.p));
  return hi > 0 ? (hi - lo) / hi : null;
}

export const storeName = (id: string) => STORE_BY_ID[id]?.name ?? id;

export const DEAL_MAX_SPREAD = 0.5;

/** Products sold in a region by enough stores, best savings first: the deals list. */
export function dealsIn(region: RegionCode, limit = 48, list: Product[] = getProducts()): { f: Product; spread: number; best: Best }[] {
  const out: { f: Product; spread: number; best: Best }[] = [];
  for (const f of list) {
    const s = spreadIn(f, region);
    const best = bestIn(f, region);
    // Over half off the dearest store is far more often two different variants than a bargain (the persona pass, 2026-11-10: a
    // A$51 vs A$199 harness led "Biggest savings"); such a part keeps its page and its "save up to", but is not advertised as a deal.
    if (s != null && s >= 0.1 && s <= DEAL_MAX_SPREAD && best && best.offer.st === "in") out.push({ f, spread: s, best });
  }
  return out.sort((a, b) => b.spread - a.spread || a.f.name.localeCompare(b.f.name)).slice(0, limit);
}

export function catCounts(): Record<CatKey, number> {
  const c = Object.fromEntries(CATEGORIES.map((l) => [l.key, 0])) as Record<CatKey, number>;
  for (const f of getProducts()) c[f.cat]++;
  return c;
}

/** Newest first-seen products (new launches and new stock). */
export function newest(limit = 24): Product[] {
  return getProducts().slice().sort((a, b) => b.first.localeCompare(a.first) || storeCount(b) - storeCount(a) || a.name.localeCompare(b.name)).slice(0, limit);
}

/** Most-stocked products: a stand-in for popularity until click data exists. */
export function popular(limit = 24, list: Product[] = getProducts()): Product[] {
  return list.slice().sort((a, b) => storeCount(b) - storeCount(a) || a.name.localeCompare(b.name)).slice(0, limit);
}

/** Products someone can order in this region today. */
export function orderableIn(region: RegionCode, list: Product[] = getProducts()): Product[] {
  return list.filter((f) => f.offers[region]?.some((o) => o.st !== "out"));
}

/** Most-stocked products in a region (a stand-in for popularity). */
export function popularIn(region: RegionCode, limit = 24, list: Product[] = getProducts()): Product[] {
  return orderableIn(region, list)
    .sort((a, b) => (b.offers[region]?.length ?? 0) - (a.offers[region]?.length ?? 0) || a.name.localeCompare(b.name))
    .slice(0, limit);
}

/** Newest products orderable in a region. */
export function newestIn(region: RegionCode, limit = 24, list: Product[] = getProducts()): Product[] {
  return orderableIn(region, list)
    .sort((a, b) => b.first.localeCompare(a.first) || a.name.localeCompare(b.name))
    .slice(0, limit);
}

/** The cheapest orderable products of a list in a region, cheapest first. */
export function cheapestIn(region: RegionCode, list: Product[], limit = 24): { f: Product; best: Best }[] {
  return list
    .flatMap((f) => {
      const best = bestIn(f, region);
      return best && best.stores >= 2 ? [{ f, best }] : [];
    })
    .sort((a, b) => a.best.offer.p - b.best.offer.p || a.f.name.localeCompare(b.f.name))
    .slice(0, limit);
}

/** Stores with at least one listed product, and how many. */
export function activeStores(): Record<string, number> {
  const c: Record<string, number> = {};
  for (const f of getProducts()) for (const o of Object.values(f.offers)) for (const x of o ?? []) c[x.s] = (c[x.s] ?? 0) + 1;
  return c;
}

export interface BrandInfo {
  slug: string;
  name: string;
  products: Product[];
}

/** A brand gets a page once this many of its products are compared. */
export const BRAND_PAGE_MIN = 3;

/** Every brand with a page, most products first. */
export function getBrands(): BrandInfo[] {
  return once("brands", buildBrands);
}

function buildBrands(): BrandInfo[] {
  const by = new Map<string, BrandInfo>();
  for (const f of getProducts()) {
    if (!f.b) continue;
    const b = by.get(f.b) ?? { slug: f.b, name: f.brand, products: [] };
    b.products.push(f);
    by.set(f.b, b);
  }
  return [...by.values()].filter((b) => b.products.length >= BRAND_PAGE_MIN).sort((a, b) => b.products.length - a.products.length || a.name.localeCompare(b.name));
}

export function getBrand(slug: string): BrandInfo | undefined {
  return once("brandBySlug", () => new Map(getBrands().map((b) => [b.slug, b]))).get(slug);
}

/** Brands with a page, by slug: product pages link only to these. */
export function brandPages(): Set<string> {
  return once("brandPages", () => new Set(getBrands().map((b) => b.slug)));
}



/** Chip labels for a family: two variants that read the same (an old and a new
 *  packaging, both 150 ml) are told apart by the end of their barcode. */
export function variantLabels(list: Product[]): Map<string, string> {
  const base = new Map(list.map((f) => [f.ean, variantLabel(f)]));
  const seen = new Map<string, number>();
  for (const l of base.values()) seen.set(l, (seen.get(l) ?? 0) + 1);
  return new Map(list.map((f) => [f.ean, seen.get(base.get(f.ean)!)! > 1 ? `${base.get(f.ean)} · …${f.ean.slice(-4)}` : base.get(f.ean)!]));
}

/** The cheapest store for one of this product with delivery added, among the
 *  orderable stores whose delivery we know; null when it is the same store as
 *  the cheapest item price, or nothing is known. `known` / `of` say how many
 *  stores the comparison covers. */
export function cheapestDelivered(f: Product, region: RegionCode): { offer: Offer; total: number; delivery: number; known: number; of: number } | null {
  const ship = getShipping();
  const orderable = (f.offers[region] ?? []).filter((o) => o.st !== "out");
  if (orderable.length < 2) return null;
  let best: { offer: Offer; total: number; delivery: number } | null = null;
  let known = 0;
  for (const o of orderable) {
    const d = deliveryFor(ship[o.s], o.p);
    if (d == null) continue;
    known++;
    if (!best || o.p + d < best.total) best = { offer: o, total: o.p + d, delivery: d };
  }
  const cheapest = orderable.reduce((a, b) => (b.p < a.p ? b : a));
  if (!best || best.offer.s === cheapest.s || known < 2) return null;
  return { ...best, known, of: orderable.length };
}

/**
 * The cheapest in-stock offer by delivered total (mobile fixes, 2026-12-02, BUG-05: the table sorts by total incl. shipping, so the
 * header and the BEST PRICE tag must name the same store the table puts first). DexCompare's rank rule (lib/shipping-rank.ts):
 * in-stock rows with known delivery by price + delivery, then in-stock rows with unknown delivery in price order. Null when
 * nothing is in stock. The item price is unchanged: only which store is cheapest moves.
 */
export function bestTotalIn(f: Product, region: RegionCode): Offer | null {
  const orderable = (f.offers[region] ?? []).filter((o) => o.st !== "out");
  if (!orderable.length) return null;
  const ship = getShipping();
  const known = orderable.filter((o) => deliveryFor(ship[o.s], o.p) != null);
  if (known.length) {
    known.sort((a, b) => a.p + deliveryFor(ship[a.s], a.p)! - (b.p + deliveryFor(ship[b.s], b.p)!));
    return known[0];
  }
  return orderable.reduce((a, b) => (b.p < a.p ? b : a));
}

/** One in-stock offer's delivered total (price + delivery), or null when its delivery is unknown. */
export function deliveredTotalOf(o: Offer, region: RegionCode): number | null {
  const d = deliveryFor(getShipping()[o.s], o.p);
  return d == null ? null : o.p + d;
}

// "Smells like" (lib/notes.ts, DECISIONS.md 2026-11-06): the notes stores list for each barcode.
export const getNotes = (): NotesFile => load<NotesFile>("notes.json", {});

/** A product's notes: its own barcode's, else those of another size of the same
 *  fragrance (same house, same name and concentration: familyKey), when every
 *  size that has notes agrees. undefined: no store lists them, and no panel shows. */
export function notesOf(f: Product): (Pyramid & { n: number }) | undefined {
  const all = getNotes();
  if (all[f.ean]) return all[f.ean];
  const sib = variantsOf(f).map((v) => all[v.ean]).filter(Boolean);
  if (!sib.length) return undefined;
  const key = (p: Pyramid) => allNotes(p).slice().sort().join(",");
  return sib.every((p) => key(p) === key(sib[0])) ? sib[0] : undefined;
}

/** A note gets its own page (/notes/<key>) once this many products list it. */
export const NOTE_PAGE_MIN = 8;

/** note key → the products whose notes name it (own barcode or a size's), most widely stocked first. */
function productsByNote(): Map<string, Product[]> {
  return once("byNote", () => {
    const m = new Map<string, Product[]>();
    for (const f of getProducts()) {
      const p = notesOf(f);
      if (!p) continue;
      for (const k of allNotes(p)) m.set(k, [...(m.get(k) ?? []), f]);
    }
    for (const list of m.values()) list.sort((a, b) => storeCount(b) - storeCount(a) || a.name.localeCompare(b.name));
    return m;
  });
}

export function productsWithNote(key: string): Product[] {
  return [...(productsByNote().get(key) ?? [])];
}

/** Notes with a page, most common first. */
export function notePages(): { note: NoteInfo; count: number }[] {
  return once("notePages", () =>
    NOTES.map((note) => ({ note, count: productsByNote().get(note.key)?.length ?? 0 }))
      .filter((x) => x.count >= NOTE_PAGE_MIN)
      .sort((a, b) => b.count - a.count || a.note.name.localeCompare(b.note.name)),
  );
}

export function hasNotePage(key: string): boolean {
  return once("notePageSet", () => new Set(notePages().map((x) => x.note.key))).has(key);
}

// Shop by part code (lib/fit-codes.ts, DECISIONS.md 2026-11-08): section → code slug → its code and products,
// most widely stocked first.
export function fitHubs(): Map<CatKey, Map<string, { code: string; products: Product[] }>> {
  return once("fitHubs", () => {
    const m = new Map<CatKey, Map<string, { code: string; products: Product[] }>>();
    for (const f of getProducts()) {
      if (!FIT_CAT_KEYS.has(f.cat)) continue;
      const code = partCode(f.name, f.cat);
      if (!code) continue;
      const bySlug = m.get(f.cat) ?? new Map();
      m.set(f.cat, bySlug);
      const k = codeSlug(code);
      const hub = bySlug.get(k) ?? { code, products: [] };
      hub.products.push(f);
      bySlug.set(k, hub);
    }
    for (const bySlug of m.values()) for (const h of bySlug.values()) h.products.sort((a, b) => storeCount(b) - storeCount(a) || a.name.localeCompare(b.name));
    return m;
  });
}

export const fitHub = (cat: string, slug: string) => fitHubs().get(cat as CatKey)?.get(slug);
