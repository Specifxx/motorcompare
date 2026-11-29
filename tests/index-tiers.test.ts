import { test } from "node:test";
import assert from "node:assert/strict";
import { catIndexable, inSitemap, isIndexable, prebuiltProducts, PREBUILT_PRODUCTS } from "@/lib/index-tiers";
import type { Offer, Product } from "@/lib/types";

const o = (s: string, st: "in" | "out" = "in"): Offer => ({ s, p: 1000, st, u: "/x" });
const prod = (offers: Product["offers"], cat = "oil") => ({ cat, offers }) as unknown as Product;

test("the sitemap's first tier: 3+ stores in a region, or 2+ in two regions", () => {
  const two = prod({ US: [o("a"), o("b")] });
  assert.equal(isIndexable(two), false, "two stores in one region: listed for visitors, noindex (2026-11-10)");
  assert.equal(inSitemap(two), false);
  assert.equal(isIndexable(prod({ US: [o("a"), o("b"), o("c")] })), true);
  assert.equal(inSitemap(prod({ US: [o("a"), o("b"), o("c")] })), true);
  assert.equal(inSitemap(prod({ US: [o("a"), o("b")], UK: [o("c"), o("d")] })), true);
  assert.equal(inSitemap(prod({ US: [o("a", "out"), o("b", "out"), o("c", "out")] })), false, "sold out everywhere");
});

test("the build prerenders only the most widely stocked sitemap products", () => {
  const p = (slug: string, n: number) => ({ slug, cat: "oil", offers: { US: Array.from({ length: n }, (_, i) => o(`s${i}`)) } }) as unknown as Product;
  const many = Array.from({ length: PREBUILT_PRODUCTS + 50 }, (_, i) => p(`p${i}`, 3 + (i % 7)));
  const picked = prebuiltProducts([p("thin", 2), ...many]);
  assert.equal(picked.length, PREBUILT_PRODUCTS);
  assert.ok(!picked.some((f) => f.slug === "thin"), "outside the sitemap tier: rendered on first visit");
  assert.ok(picked.every((f) => (f.offers.US?.length ?? 0) >= picked[picked.length - 1].offers.US!.length));
});

test("the focus: only everyday parts (code or size fit) ask Google to index them (owner, 2026-11-29)", () => {
  const three = { US: [o("a"), o("b"), o("c")] };
  assert.equal(isIndexable(prod(three, "wipers")), true);
  assert.equal(isIndexable(prod(three, "accessories")), true);
  for (const cat of ["turbo", "suspension", "brakes", "other", "exhaust"]) {
    assert.equal(isIndexable(prod(three, cat)), false, `${cat} stays for visitors, noindex`);
    assert.equal(inSitemap(prod(three, cat)), false);
  }
  assert.equal(catIndexable("oil", 3), true);
  assert.equal(catIndexable("oil", 2), false);
  assert.equal(catIndexable("turbo", 3000), false, "a big hub outside the focus is still noindex");
});
