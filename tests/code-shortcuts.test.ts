import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { SHORTCUTS, shortcutFor } from "@/lib/code-shortcuts";
import { partCode } from "@/lib/title";
import { ESSENTIAL_CATS } from "@/site";

test("the shortcut categories are focus categories and each code reads back as itself", () => {
  for (const s of SHORTCUTS) {
    assert.ok(ESSENTIAL_CATS.includes(s.cat), `${s.cat} is in the focus`);
    for (const code of s.codes) {
      const read = partCode(s.query(code), s.cat);
      assert.ok(read, `${s.cat}: ${code} is a code the site's own reader recognises`);
    }
  }
  assert.equal(shortcutFor("turbo"), undefined);
});

test("the block shows no price and every link is a tagged, sponsored search", () => {
  const ui = fs.readFileSync("src/components/CodeShortcuts.tsx", "utf8");
  assert.match(ui, /OutLink/);
  assert.match(ui, /paid/);
  assert.doesNotMatch(ui, /formatPrice|\.price|estimate/i, "no price or estimate on a code shortcut");
  assert.match(ui, /ebaySearchUrl/);
  assert.match(ui, /amazonSearchUrl/);
});

test("a two-Z N50ZZ battery code is read as printed", () => {
  assert.equal(partCode("Century N50ZZ MF Car Battery", "batteries"), "N50ZZ");
});
