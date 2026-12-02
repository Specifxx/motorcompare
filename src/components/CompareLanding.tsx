// One shared render for the "Compare [thing] prices" landing pages (lib/compare-pages.ts):
// intro with real counts, per-region Popular now / Biggest savings / Highest-priced
// rows, a compare-by-part row, and a printed FAQ with FAQPage JSON-LD. Every
// region's prices are in the HTML (the site's one-URL-per-page design); the
// visitor's region is picked in the browser, so each region's rows sit in its
// own .rp block, as on /deals and /popular. One native in-content ad block below
// the content, as on every list page.
import Link from "next/link";
import { TileGrid } from "./ProductTile";
import { PageHead, Section } from "./Section";
import { InlineAds } from "./InlineAds";
import { Crumbs, JsonLd, faqLd } from "@/lib/seo";
import { SITE } from "@/site";
import { comparePartLinks, regionPhrase, type ComparePageData } from "@/lib/compare-pages";

function itemListLd(page: ComparePageData) {
  const us = page.sections.find((s) => s.region === "US");
  const items = (us?.popular ?? []).slice(0, 10);
  if (!items.length) return null;
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    itemListElement: items.map((f, i) => ({ "@type": "ListItem", position: i + 1, name: f.name, url: `${SITE.url}/product/${f.slug}` })),
  };
}

export function CompareLanding({ page }: { page: ComparePageData }) {
  const { def, stats, sections, faq } = page;
  const parts = comparePartLinks();
  const itemList = itemListLd(page);
  return (
    <div className="mx-auto max-w-6xl px-4">
      <Crumbs items={[{ name: def.h1, path: `/${def.slug}` }]} />
      <PageHead
        eyebrow="Compare prices"
        title={def.h1}
        sub={
          <p>
            {def.about} {stats.total.toLocaleString("en-US")} {def.keyword} compared across {stats.stores} real stores
            {stats.regions.length > 0 &&
              `, ${stats.regions.map((c) => `${stats.inStockByRegion[c]?.toLocaleString("en-US")} in stock ${regionPhrase(c)}`).join(", ")}`}
            , matched by part number. Prices show for your region; change it at the top.
          </p>
        }
      />
      {sections.map((s) => (
        <div key={s.region} className={`rp rp-${s.region}`}>
          {s.popular.length > 0 && (
            <Section title={`Popular now ${regionPhrase(s.region)}`}>
              <TileGrid products={s.popular} region={s.region} />
            </Section>
          )}
          {s.deals.length > 0 && (
            <Section title={`Biggest savings ${regionPhrase(s.region)}`} href="/deals" more="All deals">
              <TileGrid products={s.deals} region={s.region} />
            </Section>
          )}
          {s.dearest.length > 0 && (
            <Section title={`Highest-priced in stock ${regionPhrase(s.region)}`}>
              <TileGrid products={s.dearest} region={s.region} />
            </Section>
          )}
        </div>
      ))}
      <nav aria-label="Compare by part" className="mt-10">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-soft">Compare by part</p>
        <ul className="flex flex-wrap gap-1.5">
          {parts.map((l) => (
            <li key={l.href}>
              <Link prefetch={false} href={l.href} className="chip border border-line bg-card px-3 py-1 text-sm text-ink hover:border-soft">
                {l.name} <span className="text-soft">{l.n.toLocaleString("en-US")}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <section className="mt-10">
        <h2 className="h-display mb-3 text-xl sm:text-2xl">Frequently asked questions</h2>
        <dl>
          {faq.map(([q, a]) => (
            <div key={q} className="mb-4">
              <dt className="font-semibold">{q}</dt>
              <dd className="mt-1 text-soft">{a}</dd>
            </div>
          ))}
        </dl>
        <JsonLd data={faqLd(faq)} />
        {itemList && <JsonLd data={itemList} />}
      </section>
      <InlineAds page={def.slug} />
    </div>
  );
}
