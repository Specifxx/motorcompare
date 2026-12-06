import { SEASON_BOOT_SCRIPT, CHRISTMAS_FESTIVE_LAYER } from "@/lib/season";
import localFont from "next/font/local";
import { MOTION_BOOT, MOTION_SCRIPT } from "@/lib/motion";
import type { Metadata, Viewport } from "next";
import { Analytics } from "@vercel/analytics/react";
import { ShareArrival } from "@/components/ShareArrival";
import "./globals.css";
// The cart list's styles (components/cart): imported here, never from a component, so node tests can load them.
import "@/components/cart/cart.css";
import "@/components/cart/cart-drawer.css";
import "@/components/site-reviews/site-reviews.css";
import { DEFAULT_REGION, SITE } from "@/site";
import { ACTIVE_REGIONS } from "@/lib/regions";
import { Header } from "@/components/Header";
import { HolidayStrip } from "@/components/HolidayStrip";
import { Footer } from "@/components/Footer";
import { QuickView } from "@/components/QuickView";
import { RailDock } from "@/components/InlineAds";
import { SideRails } from "@/components/SideRails";
import { RateCard } from "@/components/site-reviews/RateCard";
import { DealsPopup } from "@/components/DealsPopup";
import { headerMenus, navGroups, quickLinks } from "@/lib/nav";
import { menuFacts } from "@/lib/menu-facts";
import { CategoryStrip } from "@/components/CategoryStrip";
import { catCounts, getBrands, getMeta } from "@/lib/data";
import { niceDate } from "@/lib/format";
import { BottomNav } from "@/components/BottomNav";
import { BOTTOM_NAV } from "@/lib/bottom-nav";


// Fonts (2026-11-18, "Speed up sites on mobile"): the latin files of the same variable fonts, bundled through next/font
// (OFL, src/app/fonts) instead of @fontsource's CSS. next/font preloads them and draws the first paint in a fallback
// sized to match, and display "optional" never swaps a face in after the text is laid out: with @fontsource's swap,
// the text re-wrapped when the font landed and moved everything below it (Lighthouse mobile layout shift 0.07 to 0.13,
// live). The DexCompare engine made the same choice for the same reason (MTG Compare measured 0.209 with swap).
const inter = localFont({ src: "./fonts/Inter-latin.woff2", weight: "100 900", style: "normal", display: "optional", variable: "--font-inter", adjustFontFallback: "Arial" });
const barlow = localFont({ src: [{ path: "./fonts/BarlowCondensed-latin-600.woff2", weight: "600", style: "normal" }, { path: "./fonts/BarlowCondensed-latin-700.woff2", weight: "700", style: "normal" }], display: "optional", variable: "--font-barlow", adjustFontFallback: "Arial" });

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: { default: `${SITE.name}: ${SITE.tagline}`, template: `%s | ${SITE.name}` },
  description: SITE.description,
  openGraph: { siteName: SITE.name, type: "website", locale: "en" },
  twitter: { card: "summary_large_image" },
  verification: process.env.GOOGLE_SITE_VERIFICATION ? { google: process.env.GOOGLE_SITE_VERIFICATION } : undefined,
};

export const viewport: Viewport = {
  themeColor: [
    { color: "#10141a" },
  ],
};

// Runs before paint: the visitor's saved region (else one guessed from their
// time zone) and theme, so the right prices show with no flash and no cookie.
const zones = JSON.stringify(ACTIVE_REGIONS.map((r) => [r.code, r.zones]));
const BOOT = `(function(){var d=document.documentElement;try{var r=${ACTIVE_REGIONS.length > 1 ? 'localStorage.getItem("sc-region")' : "null"};if(!r){var z=Intl.DateTimeFormat().resolvedOptions().timeZone||"",b="${DEFAULT_REGION}",l=0;${zones}.forEach(function(e){e[1].forEach(function(p){if(z.indexOf(p)===0&&p.length>l){b=e[0];l=p.length}})});r=b}d.dataset.region=r;var t=localStorage.getItem("sc-theme");d.dataset.theme=t==="day"?"day":"night"}catch(e){d.dataset.region="${DEFAULT_REGION}"}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const meta = getMeta();
  const groups = navGroups(
    catCounts(),
    getBrands()
      .slice(0, 8)
      .map((b) => ({ slug: b.slug, name: b.name })),
  );
  return (
    <html className={`${inter.variable} ${barlow.variable}`} lang="en" data-theme="night" data-festive={CHRISTMAS_FESTIVE_LAYER ? "" : undefined} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: BOOT }} />
        {/* The holiday look (1 November to Boxing Day): data-season on <html> from the visitor's own date. lib/season.ts. */}
        <script dangerouslySetInnerHTML={{ __html: SEASON_BOOT_SCRIPT }} />
        {/* Premium members see the same ads as everyone (owner, 2026-12-01/02: ad-free is not a Premium feature). No ad-free script. */}
        {/* The motion layer (lib/motion.ts): data-motion before paint, unless the visitor prefers reduced motion. */}
        <script dangerouslySetInnerHTML={{ __html: MOTION_BOOT }} />
        {/* Impact (affiliate network) site check, in the exact form Impact gives: a `value` attribute. */}
        <meta {...({ name: "impact-site-verification", value: "dbc0aeb6-f2fc-4984-84b0-f5ec9f8a633c" } as object)} />
      </head>
      <body className="min-h-screen font-sans antialiased">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-1">
          Skip to content
        </a>
        <Header groups={groups} menus={headerMenus(groups, menuFacts())} />
        {/* Below lg: the sections one swipe away (the side panel carries them from lg). */}
        <CategoryStrip links={quickLinks(groups)} />
        <HolidayStrip />
        <div className="flex">
          <main id="main" className="min-w-0 flex-1 pb-6">
            {children}
          </main>
        </div>
        <Footer updated={meta ? niceDate(meta.updatedAt) : null} />
        {/* Ad cards in the gutters from 1600px (owner, 2026-12-06): fixed, so they never move the page. */}
        <SideRails />
        <QuickView />
        {/* Rate us (owner, 2026-11-03): the corner card, asking only after real use; the ratings are kept by the shared review service. */}
        <RateCard />
        {/* Black Friday and after: real Amazon and eBay products in a corner card, once a visit (owner, 2026-11-28). */}
        <DealsPopup />
        {/* Phones: the eBay tiles in the phone dock, after a scroll, never on a product page. */}
        {SITE.sideRails && <RailDock />}
        <Analytics />
        <ShareArrival />
        {/* Scroll reveals: shows what is on screen, then lets the rest ease in as it scrolls into view. */}
        <script dangerouslySetInnerHTML={{ __html: MOTION_SCRIPT }} />
        {/* The phone bottom nav (components/BottomNav.tsx, lib/bottom-nav.ts): browser only, phones only, BOTTOM_NAV is its switch. */}
        {BOTTOM_NAV !== "off" && <BottomNav mode={BOTTOM_NAV} />}
      </body>
    </html>
  );
}
