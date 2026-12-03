// eBay listings for each product, looked up by its barcode through the Browse
// API (GitHub Actions only: the website never calls eBay and holds no eBay
// key). Off until EBAY_CLIENT_ID / EBAY_CLIENT_SECRET exist (a green no-op).
// One call per (product, region), home-page, popular and new products first,
// the US first among equals, the rest weekly and empty searches every three weeks
// (planEbay), capped at 3,300 per eBay quota day (this site's share of Cyberpunk Compare's keyset) however many runs there are.
import fs from "node:fs";
import path from "node:path";
import type { RegionCode } from "@/site";
import { getProducts } from "@/lib/data";
import { ebayPriority } from "@/lib/ebay-prio";
import { LAYER_FALLBACK_CALLS, layerHealthy } from "@/lib/data-layer";
import { EBAY_MARKET as MARKET, EBAY_REGION_SHARE, ebayPick, ebayQuotaDay, ebaySearchSpec, planEbay, type EbayItem } from "@/lib/ebay";
import { isFeatured } from "@/lib/featured";
import { ACTIVE_REGIONS } from "@/lib/regions";
import type { EbayData, Meta } from "@/lib/types";

/** This site's share of Cyberpunk Compare's eBay keyset (owner, 2026-11-10). Never raised without the owner: the three sites' shares
 * must stay under the keyset's 5,000 a day, or a 429 blanks the day for all three. */
const EBAY_MAX_DAILY_CALLS = 3300;

const DATA = path.join(process.cwd(), "data");
const read = <T>(p: string, f: T): T => {
  try {
    return JSON.parse(fs.readFileSync(path.join(DATA, p), "utf8")) as T;
  } catch {
    return f;
  }
};

async function token(): Promise<string> {
  const id = process.env.EBAY_CLIENT_ID!;
  const secret = process.env.EBAY_CLIENT_SECRET!;
  const r = await fetch("https://api.ebay.com/identity/v1/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}` },
    body: "grant_type=client_credentials&scope=https%3A%2F%2Fapi.ebay.com%2Foauth%2Fapi_scope",
  });
  if (!r.ok) throw new Error(`eBay token refused: HTTP ${r.status}`);
  return ((await r.json()) as { access_token: string }).access_token;
}

async function main() {
  const metaPath = path.join(DATA, "public/meta.json");
  const meta = read<Meta | null>("public/meta.json", null);
  // The rollback switch of the shared data layer pilot (DECISIONS.md, 2026-11-29): "layer" = this site's eBay rows come from
  // scripts/data-layer.ts and this pass makes no call; anything else (the default) = the direct pass below, as before.
  // The shared data layer (scripts/data-layer.ts): in layer mode, while the layer is healthy, this pass spends only a small
  // fallback budget on pairs the layer did not answer (their checked date is old); when it is not, the full budget on this
  // site's own keys. The layer is never a single point of failure.
  const layerMode = (process.env.EBAY_SOURCE || "direct") === "layer";
  const layerOk = layerMode && layerHealthy(read<{ at?: string; ok?: boolean } | null>("state/data-layer-status.json", null), Date.now());
  if (layerMode) console.log(layerOk ? `eBay: EBAY_SOURCE=layer and the layer is healthy: at most ${LAYER_FALLBACK_CALLS} fallback calls.` : "eBay: EBAY_SOURCE=layer but the layer is stale or thin: full budget on this site's own keys.");
  if (!process.env.EBAY_CLIENT_ID || !process.env.EBAY_CLIENT_SECRET) {
    console.log("eBay keys not set: skipping (no-op).");
    return;
  }
  // MotorCompare shares Cyberpunk Compare's keyset (owner, 2026-11-10: its 5,000 a day is split MotorCompare 3,300,
  // BandaiCompare 1,000, Cyberpunk Compare 600, 100 spare): 3,300 calls a day, and EBAY_DAILY_CAP can only lower it.
  // (Until 2026-11-10 it rode Compare Empire's keyset at 600.)
  // A second run on the same quota day (a manual dispatch) gets only what is left.
  const cap = Math.min(EBAY_MAX_DAILY_CALLS, Number(process.env.EBAY_DAILY_CAP || EBAY_MAX_DAILY_CALLS), layerOk ? LAYER_FALLBACK_CALLS : Infinity);
  const qday = ebayQuotaDay();
  const spent = meta?.ebay?.qday === qday ? meta.ebay.qcalls ?? 0 : 0;
  const budget = Math.max(0, cap - spent);
  const checked = read<Record<string, string>>("state/ebay-checked.json", {});
  const data = read<EbayData>("public/ebay.json", {});
  // A row from before 2026-10-31 (any seller, postage unknown) is hidden until it is searched again: search it first.
  for (const [ean, by] of Object.entries(data)) for (const [region, pick] of Object.entries(by)) if (pick && pick.sh == null) delete checked[`${ean}:${region}`];
  const products = getProducts();
  const today = new Date().toISOString().slice(0, 10);
  // Never spend a call on a market the site does not show (a region with no store).
  const regions = (Object.keys(MARKET) as RegionCode[]).filter((r) => ACTIVE_REGIONS.some((x) => x.code === r));
  const prio = ebayPriority(products, regions);
  // A pair whose last search found nothing waits longer (EBAY_EMPTY_RECHECK_DAYS), so the calls reach every product.
  // Calls go only to products of about US$20 or more in the region (owner, 2026-11-06, lib/featured.ts).
  const plan = planEbay(products, checked, regions, budget, prio, today, (ean, r) => !!data[ean]?.[r], isFeatured, EBAY_REGION_SHARE);
  if (!plan.length) {
    console.log(`eBay: nothing to search (${spent} of ${cap} calls already spent on quota day ${qday}).`);
    return;
  }
  const tok = await token();
  let calls = 0;
  let failures = 0;
  for (const { f, region } of plan) {
    const m = MARKET[region]!;
    // The same search the shared data layer makes (lib/ebay.ts ebaySearchSpec).
    const spec = ebaySearchSpec(f, region)!;
    const what = spec.q ? `q=${encodeURIComponent(spec.q)}` : `gtin=${spec.gtin}`;
    const url = `https://api.ebay.com/buy/browse/v1/item_summary/search?${what}&limit=${spec.limit}&sort=${spec.sort}&filter=${encodeURIComponent(spec.filter)}`;
    calls++;
    const r = await fetch(url, {
      headers: {
        Authorization: `Bearer ${tok}`,
        "X-EBAY-C-MARKETPLACE-ID": m.id,
        "X-EBAY-C-ENDUSERCTX": `contextualLocation=${encodeURIComponent(`country=${m.country},zip=${m.zip}`)}`,
      },
    });
    if (r.status === 429) {
      console.log("eBay 429: stopping for today.");
      break;
    }
    if (!r.ok) {
      // Nothing is written for a failed search; too many failures fail the run red.
      if (++failures >= 10) throw new Error(`eBay searches failing: HTTP ${r.status}`);
      continue;
    }
    const items = ((await r.json()) as { itemSummaries?: EbayItem[] }).itemSummaries ?? [];
    const pick = ebayPick(items, f.offers[region] ?? [], region, spec.mustName);
    const entry = (data[f.ean] ??= {});
    // Owner, 2026-12-02: a search that finds nothing keeps the last price, stamped with the day it was last
    // checked, rather than an empty row. The listing may have ended; the row says how old its price is.
    if (pick) entry[region] = { ...pick, at: today };
    else if (entry[region]) entry[region] = { ...entry[region], at: entry[region].at ?? checked[`${f.ean}:${region}`] ?? today };
    if (!Object.keys(entry).length) delete data[f.ean];
    checked[`${f.ean}:${region}`] = today;
    await new Promise((res) => setTimeout(res, 150));
  }
  // Products that left the catalogue lose their eBay rows.
  const live = new Set(products.map((f) => f.ean));
  for (const ean of Object.keys(data)) if (!live.has(ean)) delete data[ean];
  fs.writeFileSync(path.join(DATA, "public/ebay.json"), JSON.stringify(data) + "\n");
  fs.writeFileSync(path.join(DATA, "state/ebay-checked.json"), JSON.stringify(checked) + "\n");
  if (meta) {
    meta.ebay = { at: new Date().toISOString(), day: today, calls, budget, listings: Object.keys(data).length, qday, qcalls: spent + calls };
    fs.writeFileSync(metaPath, JSON.stringify(meta, null, 1) + "\n");
  }
  console.log(`eBay: ${calls} calls of ${budget}; ${Object.keys(data).length} products with an eBay listing.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
