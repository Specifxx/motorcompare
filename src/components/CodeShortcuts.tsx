import { REGIONS, type CatKey } from "@/site";
import { amazonSearchUrl, ebaySearchUrl, subId } from "@/lib/affiliate";
import { shortcutFor } from "@/lib/code-shortcuts";
import { OutLink } from "./OutLink";

/** The hub's "pick your code" block (lib/code-shortcuts.ts). Every region's links are in the HTML and CSS shows the
 *  visitor's (.rp-XX, like the homepage shelves), so the page stays one cached copy. Paid links, labelled, no prices. */
export function CodeShortcuts({ cat }: { cat: CatKey }) {
  const s = shortcutFor(cat);
  if (!s) return null;
  return (
    <section className="card mb-6 p-4 sm:p-5" aria-label={s.heading}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="h-display text-xl">{s.heading}</h2>
        <span className="rounded bg-subtle px-1 py-px text-[10px] uppercase tracking-wide">Ad</span>
      </div>
      <p className="mt-1 text-sm text-soft">{s.where} Then check eBay or Amazon for it. We show no price here: the store rows below are the price comparison.</p>
      {REGIONS.map((r) => (
        <div key={r.code} className={`rp rp-${r.code}`}>
        <ul className="mt-3 flex flex-wrap gap-2">
          {s.codes.map((code) => {
            const q = s.query(code);
            const ebay = ebaySearchUrl(q, r.code, subId(r.code, "code", cat, code, "ebay"));
            const amazon = amazonSearchUrl(q, r.code, subId(r.code, "code", cat, code, "amz"));
            return (
              <li key={code} className="inline-flex items-center gap-1 rounded-full border border-line bg-card px-3 py-1 text-sm">
                <b className="font-semibold">{code}</b>
                {ebay && (
                  <OutLink href={ebay} paid className="font-semibold text-accent-deep" event={{ source: "ebay", region: r.code, placement: `code-${cat}` }}>
                    eBay
                  </OutLink>
                )}
                {amazon && (
                  <OutLink href={amazon} paid className="font-semibold text-accent-deep" event={{ source: "amazon", region: r.code, placement: `code-${cat}` }}>
                    Amazon
                  </OutLink>
                )}
              </li>
            );
          })}
        </ul>
        </div>
      ))}
    </section>
  );
}
