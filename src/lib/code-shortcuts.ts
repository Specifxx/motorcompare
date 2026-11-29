// "Pick your code" shortcuts on the everyday category hubs (owner, 2026-11-29: the focus). Most of these categories have
// few store rows (oil and wipers are sold by chains whose sites we cannot read), so the hub also gives a buyer the way
// straight to the part: the codes people read off the old part, each a tagged eBay and Amazon search in the visitor's own
// region. Codes are the standard, public ones (viscosity grades, battery size codes, globe types, wiper lengths): never a
// price, an estimate or a fit claim. PURE (tests/code-shortcuts.test.ts).
import type { CatKey } from "@/site";

export type ShortcutCat = {
  cat: CatKey;
  /** the question the block answers */
  heading: string;
  /** where on the old part to read it (a fact the buyer checks, never "fits your car") */
  where: string;
  codes: string[];
  /** the search a code becomes on eBay and Amazon */
  query: (code: string) => string;
};

export const SHORTCUTS: ShortcutCat[] = [
  {
    cat: "oil",
    heading: "Find your oil grade",
    where: "The grade is on the oil filler cap and in your owner's manual (for example 5W-30).",
    codes: ["0W-20", "5W-20", "0W-30", "5W-30", "5W-40", "10W-30", "10W-40", "15W-40"],
    query: (c) => `${c} engine oil 5L`,
  },
  {
    cat: "batteries",
    heading: "Find your battery size",
    where: "The size code (for example N70ZZ or NS40ZL) is printed on the top or side of your old battery.",
    codes: ["N50ZZ", "N70ZZ", "NS40ZL", "NS60", "NS70", "DIN55", "DIN66"],
    query: (c) => `${c} car battery`,
  },
  {
    cat: "wipers",
    heading: "Find your wiper length",
    where: "Measure your old blade in millimetres. Driver and passenger sides are often different lengths.",
    codes: ["400mm", "450mm", "475mm", "500mm", "550mm", "600mm", "650mm", "700mm"],
    query: (c) => `${c} wiper blade`,
  },
  {
    cat: "globes",
    heading: "Find your globe code",
    where: "The code (for example H7 or H4) is printed on the base of the old globe.",
    codes: ["H1", "H3", "H4", "H7", "H11", "HB3", "HB4", "9005", "9006", "T10", "W5W"],
    query: (c) => `${c} headlight globe`,
  },
];

export const shortcutFor = (cat: CatKey): ShortcutCat | undefined => SHORTCUTS.find((s) => s.cat === cat);
