// "Compare [thing] prices" landing pages (SEO, 2026-12-02): every product from the
// site's own data only, titles/descriptions within the snippet caps, sitemap
// entries present, and no search-volume claim anywhere.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { COMPARE_PAGES, compareMetadata, compareProducts, isEngineOil, loadComparePage } from "../src/lib/compare-pages";
import { getProducts, productsOfCat } from "../src/lib/data";
import { SITE } from "../src/site";
import { allSitemapUrls } from "../src/lib/sitemap";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("every compare page's title (with the layout suffix) fits 60 characters and its description fits 160", () => {
  for (const p of COMPARE_PAGES) {
    const { title, description } = compareMetadata(p.slug);
    const rendered = `${title} | ${SITE.name}`;
    assert.ok(rendered.length <= 60, `${p.slug}: ${rendered} (${rendered.length})`);
    assert.ok(description.length <= 160, `${p.slug}: ${description} (${description.length})`);
    assert.ok(description.includes(p.keyword.split(" ")[0]), p.slug);
  }
});

test("the counts are the site's own data: all parts, engine oil by grade, batteries", () => {
  const head = loadComparePage("compare-car-parts-prices");
  assert.equal(head.stats.total, getProducts().length);
  assert.ok(head.stats.total > 10_000, `car parts: ${head.stats.total}`);
  assert.ok(head.stats.stores >= 50, `car parts stores: ${head.stats.stores}`);
  const oil = loadComparePage("compare-engine-oil-prices");
  assert.ok(oil.stats.total > 0, "engine oil has products");
  assert.ok(oil.products.every(isEngineOil), "every engine-oil product states a grade in its name");
  assert.ok(oil.stats.total < productsOfCat("oil").length, "the oil page is bottled oil only, not the whole oil category");
  const batteries = loadComparePage("compare-car-battery-prices");
  assert.equal(batteries.stats.total, productsOfCat("batteries").length);
  assert.ok(batteries.stats.total > 500, `car batteries: ${batteries.stats.total}`);
  assert.ok(batteries.stats.stores >= 10, `car battery stores: ${batteries.stats.stores}`);
});

test("every section's products are in the page's own scope, and the FAQ carries the real counts", () => {
  for (const p of COMPARE_PAGES) {
    const page = loadComparePage(p.slug);
    const inScope = new Set(compareProducts(p.scope).map((f) => f.ean));
    for (const s of page.sections) {
      for (const f of [...s.popular, ...s.deals, ...s.dearest]) assert.ok(inScope.has(f.ean), `${p.slug}: ${f.slug} out of scope`);
    }
    const faq = page.faq.map(([, a]) => a).join(" ");
    assert.ok(faq.includes(page.stats.total.toLocaleString("en-US")), `${p.slug}: FAQ states the product count`);
    assert.ok(faq.includes(String(page.stats.stores)), `${p.slug}: FAQ states the store count`);
    assert.ok(page.faq.length >= 4, `${p.slug}: at least 4 FAQ entries`);
  }
});

test("the sitemap lists all three compare pages", () => {
  const urls = new Set(allSitemapUrls().map((u) => u.url));
  for (const p of COMPARE_PAGES) assert.ok(urls.has(`${SITE.url}/${p.slug}`), p.slug);
});

test("no compare page claims a search ranking", () => {
  for (const f of ["src/lib/compare-pages.ts", "src/components/CompareLanding.tsx"]) {
    assert.doesNotMatch(read(f), /most-searched|most searched/i, f);
  }
  // The pages exist and render from the shared component.
  for (const p of COMPARE_PAGES) assert.match(read(`src/app/${p.slug}/page.tsx`), /CompareLanding/, p.slug);
});
