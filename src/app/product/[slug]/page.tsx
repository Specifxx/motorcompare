import { InlineAds } from "@/components/InlineAds";
import type { Metadata } from "next";
import { Fragment } from "react";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { culledTarget } from "@/lib/culled";
import { CAT_BY_KEY, REGIONS, SITE, type RegionCode } from "@/site";
import { fitHub, relatedParts, bestIn, bestTotalIn, cheapestDelivered, getMeta, brandPages, getEbay, getHistory, getProduct, getProducts, productsOfBrand, productsOfCat, regionsOf, spreadIn, storeCount, storeName, variantLabel, variantLabels, variantsOf } from "@/lib/data";
import { dayNumber, lowestOrderable } from "@/lib/history";
import { decimal, money, niceDate, pct } from "@/lib/format";
import { isIndexable, prebuiltProducts, productPath } from "@/lib/index-tiers";
import { buyLink } from "@/lib/affiliate";
import { ProductImage } from "@/components/ProductImage";
import { PriceTable, priceRows } from "@/components/PriceTable";
import { PriceRows } from "@/components/PriceRows";
import { PriceHistory } from "@/components/Sparkline";
import { RegionTabs } from "@/components/RegionPicker";
import { TileGrid } from "@/components/ProductTile";
import { OutLink } from "@/components/OutLink";
import { AddToBasket } from "@/components/Basket";
import { ReportPrice } from "@/components/ReportForms";
import type { Product } from "@/lib/types";
import { reviewsOf, reviewsOpen } from "@/lib/ratings";
import { SCHEMA_MIN_RATINGS, starsText, type ProductReviews } from "@/lib/reviews";
import { Stars } from "@/components/reviews/Stars";
import { ReviewsSection } from "@/components/reviews/ReviewsSection";
import { WatchButton } from "@/components/WatchButton";
import { ShareButton } from "@/components/ShareButton";
import { shareTexts } from "@/lib/share-texts";
import { JsonLd, breadcrumbLd, fitDescription, fitTitle } from "@/lib/seo";
import { isPartKey, partNoOf } from "@/lib/partno";

/** How a product id reads: the maker's part number, or the barcode on the box. */
function idOf(id: string) {
  const pn = partNoOf(id);
  return pn
    ? { label: "Part number", value: pn, same: `Same part number (${pn})`, ours: `this part's brand and part number (${pn})` }
    : { label: "Barcode (EAN)", value: id, same: `Same barcode (${id})`, ours: `this product's barcode (${id})` };
}
import { partCode } from "@/lib/title";
import { crossRefs, specsOf, statedFit } from "@/lib/specs";
import { fitSummary } from "@/lib/fitment";
import { codeSlug, FIT_INDEX_MIN, fitPath } from "@/lib/fit-codes";

// The build prerenders only the top products (prebuiltProducts, 100 of ~39,000):
// writing every page made the daily build 15+ minutes. Any other product renders
// on its first visit, from the same data in the same deployment, and is kept as a
// static file until the next release (no revalidate timer). A slug the release
// does not know is a real 404, answered by ./layout.tsx. DECISIONS.md 2026-11-06.
/** The "Will it fit?" line: the product's own code, never another part's example (Adam, 2026-11-11). */
function fitLine(cat: string, code: string | null | undefined): string {
  const base = CAT_BY_KEY[cat as keyof typeof CAT_BY_KEY].fit.replace(/\s*\((?:[^)]*\d[^)]*)\)/g, "");
  return code && ["filters", "plugs", "batteries", "globes"].includes(cat) ? `Match ${code} on your old part, or your service book.` : base;
}

export const dynamicParams = true;
export function generateStaticParams() {
  return prebuiltProducts(getProducts()).map((f) => ({ slug: f.slug }));
}

export function generateMetadata({ params }: { params: { slug: string } }): Metadata {
  const f = getProduct(params.slug);
  if (!f) return {};
  const n = storeCount(f);
  const lows = regionsOf(f)
    .map((r) => bestIn(f, r))
    .filter((b) => b != null)
    .slice(0, 2)
    .map((b) => `${money(b!.offer.p, b!.region)} ${REGIONS.find((x) => x.code === b!.region)!.phrase}`);
  const stores = `${n} store${n === 1 ? "" : "s"}`;
  // Store titles are long (median 55 characters), so the name always leads and the rest drops away to fit 60 (fitTitle).
  const title = fitTitle(`${f.name} price: compare ${stores}`, `${f.name}: compare ${stores}`, `${f.name} price comparison`, `${f.name} price`);
  const from = (k: number) => (k && lows.length ? `, from ${lows.slice(0, k).join(" and ")}` : "");
  const description = fitDescription(
    `${f.name} prices across ${n} parts stores${from(2)}. ${idOf(f.ean).same}, every store side by side, updated daily.`,
    `${f.name} prices across ${n} parts stores${from(2)}. Every store side by side, updated daily.`,
    `${f.name} prices across ${n} parts stores${from(1)}. Every store side by side, updated daily.`,
    `${f.name}: ${n} parts stores compared${from(1)}.`,
  );
  const ogTitle = typeof title === "string" ? title : title.absolute;
  return {
    title,
    description,
    alternates: { canonical: `/product/${f.slug}` },
    robots: isIndexable(f) ? undefined : { index: false, follow: true },
    // A page's openGraph replaces the root's, so a product with no store photo keeps the site's own card.
    openGraph: { title: ogTitle, description, url: `/product/${f.slug}`, images: [{ url: f.img ?? "/opengraph-image" }] },
  };
}

export default function ProductPage({ params }: { params: { slug: string } }) {
  const f = getProduct(params.slug);
  if (!f) {
    // Culled by the low-traction rule (lib/focus.ts): its category lists what is left.
    const to = culledTarget(params.slug);
    if (to) permanentRedirect(to);
    notFound();
  }
  const cat = CAT_BY_KEY[f.cat];
  const regions = regionsOf(f);
  const ebay = getEbay()[f.ean] ?? {};
  const history = getHistory()[f.ean] ?? {};
  const today = dayNumber(new Date().toISOString().slice(0, 10));
  const hasBrandPage = !!f.b && brandPages().has(f.b);
  const sameBrand = f.b ? productsOfBrand(f.b).filter((x) => x.ean !== f.ean) : [];
  const variants = variantsOf(f).sort((a, b) => variantLabel(a).localeCompare(variantLabel(b), undefined, { numeric: true }));
  const labels = variantLabels([f, ...variants]);
  const related = relatedParts(f);
  const siblings = (sameBrand.length >= 4 ? sameBrand : productsOfCat(f.cat).filter((x) => x.ean !== f.ean))
    .sort((a, b) => storeCount(b) - storeCount(a))
    .slice(0, 8);

  const rated = reviewsOf(f);
  const code = partCode(f.name, f.cat);
  const specs = specsOf(f.name, f.cat);
  const fitText = statedFit(f.name);
  const xrefs = crossRefs(f.name);
  const meta = getMeta();
  const showSchema = !!rated && rated.n >= SCHEMA_MIN_RATINGS;
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: f.name,
    ...(isPartKey(f.ean) ? { mpn: partNoOf(f.ean) } : { gtin13: f.ean, sku: f.ean }),
    size: f.size ?? undefined,
    brand: f.brand ? { "@type": "Brand", name: f.brand } : undefined,
    // Google's product taxonomy path for vehicle parts.
    category: `Vehicles & Parts > Vehicle Parts & Accessories`,
    image: f.img ?? undefined,
    url: `${SITE.url}/product/${f.slug}`,
    // Only from a real sample (SCHEMA_MIN_RATINGS), and only what the page shows.
    aggregateRating: showSchema ? { "@type": "AggregateRating", ratingValue: starsText(rated!.avg), ratingCount: rated!.n, reviewCount: rated!.w || undefined, bestRating: 5, worstRating: 1 } : undefined,
    review: showSchema && rated!.reviews.length
      ? rated!.reviews.slice(0, 10).map((r) => ({
          "@type": "Review",
          reviewRating: { "@type": "Rating", ratingValue: r.s, bestRating: 5, worstRating: 1 },
          author: { "@type": "Person", name: r.n },
          datePublished: r.d,
          name: r.t,
          reviewBody: r.b,
        }))
      : undefined,
    offers: regions
      .map((r) => {
        const orderable = (f.offers[r] ?? []).filter((o) => o.st !== "out");
        if (!orderable.length) return null;
        const ps = orderable.map((o) => o.p);
        return {
          "@type": "AggregateOffer",
          priceCurrency: REGIONS.find((x) => x.code === r)!.currency,
          lowPrice: decimal(Math.min(...ps), r),
          highPrice: decimal(Math.max(...ps), r),
          offerCount: orderable.length,
          availability: "https://schema.org/InStock",
          // Prices refresh on the daily import: good until tomorrow (schema.org priceValidUntil).
          priceValidUntil: new Date(Date.now() + 86400e3).toISOString().slice(0, 10),
        };
      })
      .filter(Boolean),
  };

  return (
    <div className="mx-auto max-w-6xl px-4 pb-28 pt-5 md:pb-10">
      {/* Through JsonLd: it escapes "<", and the reviews in it are visitors' own text. */}
      <JsonLd data={jsonLd} />
      <JsonLd data={breadcrumbLd([{ name: cat.name, path: `/${cat.key}` }, ...(hasBrandPage ? [{ name: f.brand, path: `/brands/${f.b}` }] : []), { name: f.name, path: `/product/${f.slug}` }])} />
      <nav aria-label="Breadcrumb" className="mb-4 text-sm text-soft">
        <Link prefetch={false} href="/" className="hover:text-ink">Home</Link>
        <span className="mx-1.5">/</span>
        <Link prefetch={false} href={`/${cat.key}`} className="hover:text-ink">{cat.name}</Link>
        {hasBrandPage && (
          <>
            <span className="mx-1.5">/</span>
            <Link prefetch={false} href={`/brands/${f.b}`} className="hover:text-ink">{f.brand}</Link>
          </>
        )}
      </nav>

      {/* On a phone the photo is smaller and the gap tighter, so the price card reaches the first screen. */}
      <section className="grid grid-cols-1 gap-6 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:gap-10">
        <div>
          <div className="card photo-white relative mx-auto max-w-[176px] overflow-hidden bg-white sm:max-w-sm md:max-w-none">
            <ProductImage src={f.img} alt={f.name} label={f.brand || "car part"} eager className="relative aspect-square w-full object-contain p-5 sm:p-8" />
          </div>
          <p className="mt-2 text-center text-xs text-soft">Photo from a store listing.</p>
        </div>

        <div>
          {f.brand &&
            (hasBrandPage ? (
              <Link prefetch={false} href={`/brands/${f.b}`} className="eyebrow hover:text-ink">
                {f.brand}
              </Link>
            ) : (
              <p className="eyebrow">
                {f.brand}
              </p>
            ))}
          <h1 className="h-display mt-1.5 text-[1.85rem] leading-[1.12] sm:text-[2.4rem]">{f.name}</h1>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <ShareButton title={f.name} path={`/product/${f.slug}`} texts={shareTexts(f)} />
            <WatchButton slug={f.slug} name={f.name} price={lowestOrderable(f.offers.AU)?.p ?? null} />
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5 text-xs">
            <span className="chip bg-subtle text-ink">{cat.name}</span>
            {f.size && <span className="chip bg-subtle text-ink">{f.size}</span>}
            {code &&
              (fitHub(f.cat, codeSlug(code))?.products.length ?? 0) >= FIT_INDEX_MIN ? (
              <Link prefetch={false} href={fitPath(f.cat, code)} className="chip bg-accent-pale text-accent-deep hover:underline" title={`Every ${code} we compare`}>
                Fit code {code}
              </Link>
            ) : (
              code && <span className="chip bg-accent-pale text-accent-deep">Fit code {code}</span>
            )}
            <span className="chip bg-subtle text-soft">{idOf(f.ean).label} {idOf(f.ean).value}</span>
          </div>
          {rated && rated.n > 0 && (
            <a href="#reviews" className="mt-3 inline-flex items-center gap-2 text-sm text-soft hover:text-ink">
              <Stars value={rated.avg} size={16} />
              <span className="font-semibold tabular-nums text-ink">{starsText(rated.avg)}</span>
              <span className="underline-offset-4 hover:underline">
                {rated.n} rating{rated.n === 1 ? "" : "s"}
                {rated.w ? `, ${rated.w} review${rated.w === 1 ? "" : "s"}` : ""}
              </span>
            </a>
          )}

          {variants.length > 0 && (
            <div className="mt-4">
              <p className="eyebrow mb-1.5">Other sizes</p>
              <ul className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto text-xs">
                <li>
                  <span aria-current="page" className="chip border border-ink bg-card font-semibold text-ink">{labels.get(f.ean)}</span>
                </li>
                {variants.slice(0, 60).map((v) => (
                  <li key={v.ean}>
                    <Link prefetch={false} href={productPath(v)} className="chip border border-line bg-card text-ink hover:border-soft">
                      {labels.get(v.ean)}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {regions.length > 1 && (
            <div className="mt-5">
              <p className="eyebrow mb-1.5">Prices in</p>
              <RegionTabs available={regions} />
            </div>
          )}

          {REGIONS.map((r) => {
            // The header names the same cheapest store the table puts first (mobile fixes, 2026-12-02, BUG-05): cheapest by
            // delivered total, not by item price. The big number stays the store's item price; the total is on its row.
            const priced = bestIn(f, r.code);
            const totalBest = bestTotalIn(f, r.code);
            const b = priced && totalBest ? { ...priced, offer: totalBest } : priced;
            const s = spreadIn(f, r.code);
            return (
              <div key={r.code} className={`rp rp-${r.code} mt-6`}>
                {b ? (
                  <div className="card p-6">
                    <p className="text-sm text-soft">Lowest among {b.stores} checked store{b.stores === 1 ? "" : "s"} {r.phrase}</p>
                    <p className="mt-0.5 text-4xl font-semibold tabular-nums tracking-tight text-ink">{money(b.offer.p, r.code)}</p>
                    <p className="mt-1 text-sm text-soft">
                      at <span className="font-medium text-ink">{storeName(b.offer.s)}</span> · {b.stores} store{b.stores === 1 ? "" : "s"} compared
                      {s != null && s >= 0.05 ? (
                        <>
                          {" "}· <span className="font-semibold text-save">save up to {pct(s)}</span>
                        </>
                      ) : null}
                    </p>
                    <DeliveredLine f={f} region={r.code} />
                    {(() => {
                      const link = buyLink(b.offer);
                      return (
                        <>
                          <OutLink
                            href={link.href}
                            event={{ source: b.offer.s, region: r.code, placement: "hero", ean: f.ean, to: link.to }}
                            className="btn-pop btn-buy mt-4 px-7 py-2.5 text-[15px]"
                          >
                            Shop at {storeName(b.offer.s)} <span aria-hidden>→</span>
                          </OutLink>
                        </>
                      );
                    })()}
                    <div>
                      <AddToBasket slug={f.slug} />
                    </div>
                    {/* Paid rows up where the buyer looks (owner, 2026-11-11): the same pinned eBay / Amazon rows as the table, labelled
                        "Paid link", rel sponsored, never the best price and never reordering the stores. */}
                    <div className="mt-4 border-t border-line pt-4">
                      <p className="eyebrow mb-2">Also compare on</p>
                      <PriceRows {...{ ...priceRows(f, r.code, ebay[r.code], "hero"), overseas: [], stores: [] }} />
                    </div>
                  </div>
                ) : (
                  <div className="card p-6 text-sm">
                    <p className="font-semibold">{f.offers[r.code]?.length ? `Sold out at every store ${r.phrase} right now.` : `No store ${r.phrase} lists this product yet.`}</p>
                    {regions.filter((x) => x !== r.code).length > 0 && (
                      <p className="mt-1 text-soft">
                        It is sold {regions.filter((x) => x !== r.code).map((x) => REGIONS.find((y) => y.code === x)!.phrase).join(", ")}: pick a region above, or see the retailers below.
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          <section className="card mt-8 p-6">
            <h2 className="h-display text-xl">Will it fit?</h2>
            {code && (
              <p className="mt-2 text-sm">
                Fit code: <span className="rounded border border-dashed border-ink px-2 py-0.5 font-mono font-semibold">{code}</span>
              </p>
            )}
            <p className="mt-2 text-sm leading-relaxed text-soft">{fitLine(f.cat, code)}</p>
          </section>
        </div>
      </section>

      <section className="mt-16 grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <div>
          <h2 className="h-display mb-4 text-2xl">Every store&apos;s price</h2>
          {REGIONS.map((r) => (
            <div key={r.code} className={`rp rp-${r.code}`}>
              <PriceTable f={f} region={r.code} ebay={ebay[r.code]} />
            </div>
          ))}
          {/* The fine print, folded (still in the page's HTML): the table is the point, the method is one tap away. */}
          <details className="fine mt-3 text-xs leading-relaxed text-soft">
            <summary>How these prices are checked</summary>
          <p className="mt-2">
            Prices are what each store&apos;s own site showed at our last daily check{meta ? ` (${niceDate(meta.updatedAt)})` : ""}, and they can change at any time: the store&apos;s checkout is always the final price. The big price on each row is the total for one item with delivery, where we know the delivery cost; the item price sits under it, and rows are sorted by that total, cheapest first. Delivery
            costs are each store&apos;s own quote for a small order to one city in your region, checked weekly; they can differ for your address. Every store listing here carries this product&apos;s barcode ({f.ean}), so it is the same product and
            size, not a look-alike. Multi-buys and free gifts are what the store&apos;s own cart charged for 1, 2 and 3 of this product in the last two days.{" "}
            <Link prefetch={false} href="/basket" className="font-medium text-accent-deep hover:underline">Buying several products? Compare a whole basket →</Link>
          </p>
          </details>
          <ReportPrice
            product={`${f.name} (${idOf(f.ean).value})`}
            stores={REGIONS.flatMap((r) => (f.offers[r.code] ?? []).map((o) => ({ name: `${storeName(o.s)} (${r.code})`, price: money(o.p, r.code) })))}
          />
        </div>

        <aside className="space-y-8">
          <div className="card p-6">
            <h2 className="h-display mb-3 text-lg">Price history</h2>
            {REGIONS.map((r) => (
              <div key={r.code} className={`rp rp-${r.code}`}>
                <PriceHistory series={history[r.code]} region={r.code} today={today} />
              </div>
            ))}
          </div>
          <div className="card p-6 text-sm">
            <h2 className="h-display mb-3 text-lg">Product details</h2>
            <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-1.5">
              {f.brand && (
                <>
                  <dt className="text-soft">Brand</dt>
                  <dd>{f.brand}</dd>
                </>
              )}
              <dt className="text-soft">Category</dt>
              <dd>{cat.name}</dd>
              {f.size && !specs.some((x) => x.label === "Volume" || x.label === "Blade length") && (
                <>
                  <dt className="text-soft">Size</dt>
                  <dd>{f.size}</dd>
                </>
              )}
              {specs.map((x) => (
                <Fragment key={x.label}>
                  <dt className="text-soft">{x.label}</dt>
                  <dd>{x.value}</dd>
                </Fragment>
              ))}
              <dt className="text-soft">{idOf(f.ean).label}</dt>
              <dd className="tabular-nums">{idOf(f.ean).value}</dd>
              {xrefs.length > 0 && (
                <>
                  <dt className="text-soft">Cross-reference</dt>
                  <dd className="tabular-nums">{xrefs.join(", ")}</dd>
                </>
              )}
              {f.oe && f.oe.length > 0 && (
                <>
                  <dt className="text-soft">OE numbers</dt>
                  <dd className="tabular-nums">
                    {f.oe.join(", ")}
                    <span className="mt-0.5 block text-xs text-soft">As listed by stores; check against your old part.</span>
                  </dd>
                </>
              )}
              {f.fit && Object.keys(f.fit).length > 0 ? (
                <>
                  <dt className="text-soft">Fitment, per store</dt>
                  <dd>
                    {Object.entries(f.fit).map(([sid, lines]) => {
                      const fs = fitSummary(lines, f.name);
                      return (
                        <span key={sid} className="mb-1 block">
                          <strong>{storeName(sid)}</strong> says it suits {fs.lead.length ? fs.lead.join("; ") : fs.others.slice(0, 4).map((o) => (o.n > 1 ? `${o.make} (${o.n} listings)` : o.make)).join(", ")}
                          {fs.lead.length > 0 && fs.others.length > 0 && <span className="text-soft">; also {fs.others.slice(0, 4).map((o) => (o.n > 1 ? `${o.make} (${o.n})` : o.make)).join(", ")}{fs.others.length > 4 ? ` and ${fs.others.length - 4} more makes` : ""}</span>}
                        </span>
                      );
                    })}
                    <span className="mt-0.5 block text-xs text-soft">Quoted from each store&apos;s own listing, not checked by us. Match the part number above before you buy.</span>
                  </dd>
                </>
              ) : fitText && (
                <>
                  <dt className="text-soft">Store listing says</dt>
                  <dd>
                    Suits {fitText}
                    <span className="mt-0.5 block text-xs text-soft">Quoted from the store&apos;s title, not checked by us. Match the part number above before you buy.</span>
                  </dd>
                </>
              )}
              <dt className="text-soft">Stores</dt>
              <dd>{storeCount(f)}</dd>
              <dt className="text-soft">First seen</dt>
              <dd>{niceDate(f.first)}</dd>
            </dl>
          </div>
        </aside>
      </section>

      {/* The one ad block, under the price table and the details, never beside a buy button or above a price. */}
      <InlineAds page="product" />

      {related.length > 0 && (
        <section className="mt-12">
          <h2 className="h-display mb-1 text-2xl">Related part numbers</h2>
          <p className="mb-4 text-sm text-soft">Close part numbers from the same maker, and parts a store lists with the same OE number. Check the number against your old part: we do not say what fits your car.</p>
          <TileGrid products={related} />
        </section>
      )}

      {siblings.length > 0 && (
        <section className="mt-12">
          <h2 className="h-display mb-4 text-2xl">{sameBrand.length >= 4 ? `More from ${f.brand}` : `More ${cat.name.toLowerCase()}`}</h2>
          <TileGrid products={siblings} />
        </section>
      )}

      <ReviewsSection ean={f.ean} slug={f.slug} name={f.name} data={rated} open={reviewsOpen()} />

      <section className="mt-12 max-w-3xl">
        <h2 className="h-display mb-4 text-2xl">Questions</h2>
        <Faq f={f} regions={regions} rated={rated} />
      </section>

      {/* Phone buy bar: the region's cheapest orderable store, always in reach. */}
      {REGIONS.map((r) => {
        const low = lowestOrderable(f.offers[r.code]);
        return (
          <div key={r.code} className={`rp rp-${r.code}`}>
            <div data-buybar className="fixed inset-x-0 bottom-0 z-30 flex items-center gap-3 border-t border-line bg-card/95 px-4 py-2.5 backdrop-blur md:hidden">
              <div className="min-w-0 flex-1">
                {low ? (
                  <>
                    <p className="truncate text-xs text-soft">Lowest {r.phrase}: {storeName(low.s)}</p>
                    <p className="text-xl font-semibold tabular-nums">{money(low.p, r.code)}</p>
                  </>
                ) : (
                  <p className="text-sm text-soft">No store {r.phrase} has it in stock</p>
                )}
              </div>
              {low && (
                <OutLink href={buyLink(low).href} event={{ source: low.s, region: r.code, placement: "buybar", ean: f.ean, to: buyLink(low).to }} className="btn-pop btn-buy px-6">
                  Shop
                </OutLink>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** The hero's second line: when delivery changes which store is cheapest. */
function DeliveredLine({ f, region }: { f: Product; region: RegionCode }) {
  const d = cheapestDelivered(f, region);
  if (!d) return null;
  return (
    <p className="mt-2 rounded-lg bg-subtle px-3 py-2 text-sm text-soft">
      With delivery for one item, <span className="font-medium text-ink">{storeName(d.offer.s)}</span> works out cheapest: {money(d.offer.p, region)} + {d.delivery ? money(d.delivery, region) : "free"} delivery ={" "}
      <span className="font-semibold text-ink">{money(d.total, region)}</span> (of the {d.known} stores whose delivery we know).
    </p>
  );
}

function Faq({ f, regions, rated }: { f: Product; regions: RegionCode[]; rated: ProductReviews | undefined }) {
  const qa: [string, string][] = [];
  qa.push([`Will ${f.name} fit my car?`, `${CAT_BY_KEY[f.cat].fit} Check that code against your old part or your owner's manual before you buy; when in doubt, ask the store.`]);
  // One question for every region, not one per region: the same question reworded for each country is copy written for
  // searches, not readers (search-engine-first audit, 2026-11-19).
  const cheapest = regions.flatMap((r) => {
    const b = bestIn(f, r);
    const reg = REGIONS.find((x) => x.code === r)!;
    return b ? [`${reg.phrase}, ${storeName(b.offer.s)} at ${money(b.offer.p, r)} (the lowest of ${b.stores} store${b.stores === 1 ? "" : "s"})`] : [];
  });
  if (cheapest.length) qa.push([`Where is ${f.name} cheapest?`, `At our last check: ${cheapest.join("; ")}.`]);
  if (rated && rated.n >= SCHEMA_MIN_RATINGS) {
    qa.push([`What do shoppers rate ${f.name}?`, `${starsText(rated.avg)} out of 5 from ${rated.n} MotorCompare shoppers' ratings, with ${rated.dist[4] + rated.dist[3]} giving it four or five stars.`]);
  }
  qa.push([
    `How do you know every store sells the same ${f.name}?`,
    isPartKey(f.ean)
      ? `We match listings only by the brand and the maker's own part number (${f.brand} ${partNoOf(f.ean)}). A listing without that exact number is left out rather than guessed, so other sizes, look-alike parts and different fitments never get mixed up.`
      : `We match listings only by the barcode printed on the box (${f.ean}). A listing without that barcode is left out rather than guessed, so other sizes, look-alike parts and different fitments never get mixed up.`,
  ]);
  qa.push([
    "Are these prices with shipping?",
    "The big price on each row is the total for one item with delivery, where we know the delivery cost, and the rows are sorted by that total, cheapest first. The item price sits under the total. Under each store we show what delivery cost in that store's own quote for a small order to a city in your region (checked weekly), and from what order total it becomes free, when we know it. Your address can change the cost, so check the store's checkout before you buy. Buying several products? The basket compares whole orders with delivery.",
  ]);
  const ld = { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: qa.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) };
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld) }} />
      <div className="divide-y divide-line rounded-xl border border-line bg-card">
        {qa.map(([q, a]) => (
          <details key={q} className="group px-5 py-4">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium">
              {q}
              <span aria-hidden className="text-soft transition group-open:rotate-45">+</span>
            </summary>
            <p className="mt-2 text-sm leading-relaxed text-soft">{a}</p>
          </details>
        ))}
      </div>
    </>
  );
}
