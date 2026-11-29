// MotorCompare and Compare Empire's shared data layer (data-layer.yml, daily; DECISIONS.md 2026-11-29).
// 1. Writes data/data-layer/requests.json: every eBay search this site wants, with how often (the layer reads it).
// 2. EBAY_SOURCE=direct (default, the pilot's shadow): reads the layer's answers, applies this site's own ebayPick and
//    logs how they differ from the rows the site shows (data/state/data-layer-shadow.json). Nothing shown changes.
// 3. EBAY_SOURCE=layer: writes data/public/ebay.json from the layer's answers instead; scripts/ebay-import.ts then spends
//    only LAYER_FALLBACK_CALLS on what the layer did not answer (its full budget when the layer is down). Rollback: direct.
// requests.json is rewritten only when the list changes; the status file commits on every run.
// Never calls eBay. A layer that cannot be read changes nothing.
import fs from "node:fs";
import path from "node:path";
import type { RegionCode } from "@/site";
import { getProducts } from "@/lib/data";
import { EBAY_MARKET, ebayQuotaDay } from "@/lib/ebay";
import { ebayPriority } from "@/lib/ebay-prio";
import { isFeatured } from "@/lib/featured";
import { ACTIVE_REGIONS } from "@/lib/regions";
import { compareRows, fresh, LAYER_CACHE, LAYER_MIN_COVERAGE, layerKey, layerRequest, layerTier, packRequests, pickFromLayer, type LayerMarket, type LayerRequest, type ShadowVerdict } from "@/lib/data-layer";
import type { EbayData, Meta } from "@/lib/types";

const DATA = path.join(process.cwd(), "data");
const read = <T>(p: string, f: T): T => {
  try {
    return JSON.parse(fs.readFileSync(path.join(DATA, p), "utf8")) as T;
  } catch {
    return f;
  }
};
const write = (p: string, v: unknown, pretty = false) => {
  fs.mkdirSync(path.dirname(path.join(DATA, p)), { recursive: true });
  fs.writeFileSync(path.join(DATA, p), (pretty ? JSON.stringify(v, null, 1) : JSON.stringify(v)) + "\n");
};

async function main() {
  const mode = (process.env.EBAY_SOURCE || "direct") === "layer" ? "layer" : "shadow";
  const now = Date.now();
  const products = getProducts();
  const regions = (Object.keys(EBAY_MARKET) as RegionCode[]).filter((r) => ACTIVE_REGIONS.some((x) => x.code === r));
  const data = read<EbayData>("public/ebay.json", {});
  const prio = ebayPriority(products, regions);
  const checked = read<Record<string, string>>("state/ebay-checked.json", {});

  // 1. The requests: every pair the direct pass would ever search (stores sell it, about US$20 or more).
  const pairs: { f: (typeof products)[number]; region: RegionCode; req: LayerRequest; key: string }[] = [];
  for (const f of products)
    for (const region of regions) {
      if (!f.offers[region]?.length || !isFeatured(f, region)) continue;
      const req = layerRequest(f, region, layerTier(prio(f, region), !!data[f.ean]?.[region], !!checked[`${f.ean}:${region}`]));
      if (req) pairs.push({ f, region, req, key: layerKey(req) });
    }
  const requests = pairs.map((p) => p.req).sort((a, b) => a.tier - b.tier || layerKey(a).localeCompare(layerKey(b)));
  const packed = packRequests(requests);
  const prev = read<{ markets?: unknown }>("data-layer/requests.json", {});
  // Rewritten only when the list changed, so an unchanged day makes no commit.
  if (JSON.stringify(prev.markets) !== JSON.stringify(packed)) write("data-layer/requests.json", { v: 2, site: "motor", at: new Date(now).toISOString(), markets: packed });
  const byTier = [1, 2, 3, 4].map((t) => requests.filter((r) => r.tier === t).length);
  console.log(`Requests: ${requests.length} (tier 1-4: ${byTier.join(" / ")}).`);

  // 2. The layer's answers.
  const markets = new Map<string, LayerMarket>();
  for (const m of new Set(pairs.map((p) => p.req.market))) {
    try {
      const r = await fetch(`${LAYER_CACHE}/${m}.json`, { signal: AbortSignal.timeout(30_000) });
      if (r.ok) markets.set(m, (await r.json()) as LayerMarket);
      else console.log(`Layer ${m}: HTTP ${r.status} (nothing cached yet).`);
    } catch (e) {
      console.log(`Layer ${m}: ${(e as Error).message}`);
    }
  }
  // The fallback signal (layerHealthy): written on every run, so the import's eBay pass and the ops monitor can see it.
  const status = (ok: boolean, coverage: Record<string, number>) => write("state/data-layer-status.json", { at: new Date(now).toISOString(), ok, coverage }, true);
  if (!markets.size) {
    status(false, {});
    write("state/data-layer-shadow.json", { ...read<object>("state/data-layer-shadow.json", {}), note: "the layer has no answers yet" }, true);
    console.log("The layer has no answers yet: nothing compared, nothing changed.");
    return;
  }

  const counts: Record<ShadowVerdict, number> = { same: 0, close: 0, differs: 0, "layer-only": 0, "site-only": 0, "both-none": 0, "not-fetched": 0 };
  const samples: { k: string; r: RegionCode; v: ShadowVerdict; site?: number; layer?: number }[] = [];
  const next: EbayData = mode === "layer" ? structuredClone(data) : {};
  let changed = 0;
  const asked: Record<string, number> = {};
  const answered: Record<string, number> = {};
  for (const { f, region, req, key } of pairs) {
    const e = markets.get(req.market)?.entries[key];
    const ok = fresh(e, req.tier, now);
    asked[req.market] = (asked[req.market] ?? 0) + 1;
    if (ok) answered[req.market] = (answered[req.market] ?? 0) + 1;
    const layer = ok ? pickFromLayer(e, f, region) : undefined;
    const v = compareRows(data[f.ean]?.[region], layer);
    counts[v]++;
    if ((v === "differs" || v === "layer-only" || v === "site-only") && samples.length < 150)
      samples.push({ k: f.ean, r: region, v, site: data[f.ean]?.[region]?.p, layer: layer?.p });
    if (mode === "layer" && ok) {
      const entry = (next[f.ean] ??= {});
      if (layer) entry[region] = layer;
      else delete entry[region];
      if (!Object.keys(entry).length) delete next[f.ean];
      checked[`${f.ean}:${region}`] = new Date(e.at).toISOString().slice(0, 10);
      changed++;
    }
  }
  // Healthy only when every market's pairs are mostly answered fresh (LAYER_MIN_COVERAGE).
  const coverage = Object.fromEntries(Object.entries(asked).map(([m, n]) => [m, Math.round(((answered[m] ?? 0) / n) * 1000) / 1000]));
  status(Object.values(coverage).every((c) => c >= LAYER_MIN_COVERAGE), coverage);
  const compared = pairs.length - counts["not-fetched"];
  const agree = counts.same + counts.close + counts["both-none"];
  const day = ebayQuotaDay();
  const log = read<{ days?: Record<string, unknown> }>("state/data-layer-shadow.json", {});
  const days = { ...(log.days ?? {}), [day]: { mode, pairs: pairs.length, compared, agreePct: compared ? Math.round((agree / compared) * 1000) / 10 : null, ...counts } };
  // The last 30 days of summaries, and today's mismatches.
  const kept = Object.fromEntries(Object.entries(days).sort().slice(-30));
  write("state/data-layer-shadow.json", { days: kept, mismatches: samples }, true);
  console.log(`Shadow ${day}: ${compared} of ${pairs.length} pairs answered by the layer; agree ${agree}, differ ${counts.differs}, layer-only ${counts["layer-only"]}, site-only ${counts["site-only"]}.`);

  if (mode === "layer") {
    const live = new Set(products.map((f) => f.ean));
    for (const ean of Object.keys(next)) if (!live.has(ean)) delete next[ean];
    write("public/ebay.json", next);
    write("state/ebay-checked.json", checked);
    // The ops monitor's "eBay listings" check reads meta.ebay: record the layer's run (no call of this site's own).
    const metaPath = "public/meta.json";
    const meta = read<Meta | null>(metaPath, null);
    if (meta) {
      const qday = ebayQuotaDay();
      const qcalls = meta.ebay?.qday === qday ? meta.ebay.qcalls ?? 0 : 0;
      meta.ebay = { at: new Date(now).toISOString(), day: new Date(now).toISOString().slice(0, 10), calls: 0, budget: 0, listings: Object.keys(next).length, skipped: "rows from the shared data layer", qday, qcalls };
      write(metaPath, meta, true);
    }
    console.log(`Layer mode: ${changed} pairs taken from the layer; ${Object.keys(next).length} products with an eBay listing.`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
