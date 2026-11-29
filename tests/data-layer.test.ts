// The shared data layer pilot (DECISIONS.md, 2026-11-29): the layer asks eBay exactly what the direct pass asks, this
// site's own rules pick the row, and the direct pass stays the default and the rollback.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { ebaySearchSpec } from "@/lib/ebay";
import { compareRows, fresh, layerHealthy, packRequests, layerKey, layerRequest, layerTier, pickFromLayer, toEbayItem } from "@/lib/data-layer";
import type { Product } from "@/lib/types";

const prod = (ean: string, brand = "Redarc") =>
  ({ ean, brand, slug: "x", first: "2026-11-01", offers: { AU: [{ p: 40000 }, { p: 41000 }] } }) as unknown as Product;

test("a part key is searched by brand and part number, a barcode by GTIN, with the site's own filter", () => {
  const pn = ebaySearchSpec(prod("pn:redarc:BCDC1225D"), "AU")!;
  assert.equal(pn.q, "Redarc BCDC1225D");
  assert.equal(pn.market, "EBAY_AU");
  assert.equal(pn.filter, "buyingOptions:{FIXED_PRICE},conditionIds:{1000},deliveryCountry:AU,priceCurrency:AUD");
  assert.equal(pn.ctx, "country=AU,zip=2000");
  const gt = ebaySearchSpec(prod("9312345678901"), "AU")!;
  assert.equal(gt.gtin, "9312345678901");
  assert.equal(gt.q, undefined);
});

test("the direct pass builds its URL from the same spec (one search, two callers)", () => {
  const src = fs.readFileSync("scripts/ebay-import.ts", "utf8");
  assert.match(src, /ebaySearchSpec\(f, region\)/);
  assert.match(src, /ebayPick\(items, f\.offers\[region\] \?\? \[\], region, spec\.mustName\)/);
});

test("the key matches the layer's requestKey format", () => {
  const r = layerRequest(prod("pn:redarc:BCDC1225D"), "AU", 1)!;
  assert.equal(layerKey(r), "EBAY_AU|q:redarc bcdc1225d|buyingOptions:{FIXED_PRICE},conditionIds:{1000},deliveryCountry:AU,priceCurrency:AUD|country=AU,zip=2000|price|25");
});

test("tiers: home daily, popular every 3 days, rest weekly, empty searches one tier later", () => {
  assert.equal(layerTier({ tier: 0, score: 1 }, true), 1);
  assert.equal(layerTier({ tier: 1, score: 1 }, true), 2);
  assert.equal(layerTier({ tier: 2, score: 1 }, true), 3);
  assert.equal(layerTier({ tier: 2, score: 1 }, false), 4);
  // Never searched: its own tier, not the empty-search delay.
  assert.equal(layerTier({ tier: 0, score: 1 }, false, false), 1);
});

test("the layer's answer goes through this site's own ebayPick (part number in the title, local seller, postage stated)", () => {
  const f = prod("pn:redarc:BCDC1225D");
  const e = {
    at: Date.now(),
    tier: 1,
    items: [
      { id: "1", t: "Some other charger", u: "https://www.ebay.com.au/itm/1", p: "300.00", c: "AUD", sh: ["0.00", "AUD"] as [string, string], loc: "AU" },
      { id: "2", t: "REDARC BCDC1225D charger", u: "https://www.ebay.com.au/itm/2", p: "383.60", c: "AUD", loc: "AU" },
      { id: "3", t: "REDARC BCDC1225D", u: "https://www.ebay.com.au/itm/3", p: "390.00", c: "AUD", sh: ["10.00", "AUD"] as [string, string], loc: "AU" },
    ],
  };
  const pick = pickFromLayer(e, f, "AU")!;
  // Item 1 does not name the part, item 2 states no postage: item 3, delivered.
  assert.equal(pick.u, "https://www.ebay.com.au/itm/3");
  assert.equal(pick.p, 40000);
  assert.equal(pick.sh, 1000);
  assert.deepEqual(toEbayItem(e.items[0]).shippingOptions, [{ shippingCost: { value: "0.00", currency: "AUD" } }]);
});

test("an answer older than twice its tier's interval is not used", () => {
  const day = 86_400_000;
  assert.ok(fresh({ at: Date.now() - 1.5 * day, tier: 1, items: [] }, 1, Date.now()));
  assert.ok(!fresh({ at: Date.now() - 3 * day, tier: 1, items: [] }, 1, Date.now()));
  assert.ok(!fresh(undefined, 3, Date.now()));
});

test("shadow verdicts", () => {
  const row = { p: 10000, sh: 0, u: "a", t: "x", img: null };
  assert.equal(compareRows(row, undefined), "not-fetched");
  assert.equal(compareRows(row, { ...row }), "same");
  assert.equal(compareRows(row, { ...row, u: "b", p: 10150 }), "close");
  assert.equal(compareRows(row, { ...row, u: "b", p: 12000 }), "differs");
  assert.equal(compareRows(undefined, row), "layer-only");
  assert.equal(compareRows(row, null), "site-only");
});

test("direct stays the default and the rollback; layer mode cuts the direct pass to a fallback budget", () => {
  const imp = fs.readFileSync("scripts/ebay-import.ts", "utf8");
  assert.match(imp, /\(process\.env\.EBAY_SOURCE \|\| "direct"\) === "layer"/);
  const dl = fs.readFileSync("scripts/data-layer.ts", "utf8");
  assert.match(dl, /\(process\.env\.EBAY_SOURCE \|\| "direct"\) === "layer" \? "layer" : "shadow"/);
  assert.ok(!/api\.ebay\.com/.test(dl), "the data layer script never calls eBay");
  const wf = fs.readFileSync(".github/workflows/data-layer.yml", "utf8");
  assert.ok(!/\[deploy\]/i.test(wf.split("\n").filter((l) => l.includes("git commit")).join("\n")), "no deploy marker");
});

test("layer mode falls back to the site's own keys when the layer is stale, failing or missing", () => {
  const now = Date.parse("2026-12-01T06:00:00Z");
  assert.ok(layerHealthy({ ok: true, at: "2026-11-30T05:20:00Z" }, now));
  assert.ok(!layerHealthy({ ok: true, at: "2026-11-29T05:20:00Z" }, now));
  assert.ok(!layerHealthy({ ok: false, at: "2026-12-01T05:20:00Z" }, now));
  assert.ok(!layerHealthy(null, now));
  const imp = fs.readFileSync("scripts/ebay-import.ts", "utf8");
  assert.match(imp, /layerOk \? LAYER_FALLBACK_CALLS : Infinity/);
});

test("requests are packed per marketplace", () => {
  const a = layerRequest(prod("pn:redarc:BCDC1225D"), "AU", 1)!;
  const b = layerRequest(prod("9312345678901"), "AU", 3)!;
  const p = packRequests([a, b]);
  assert.deepEqual(p.EBAY_AU.rows, [["q:Redarc BCDC1225D", 1], ["g:9312345678901", 3]]);
  assert.equal(p.EBAY_AU.ctx, "country=AU,zip=2000");
});
