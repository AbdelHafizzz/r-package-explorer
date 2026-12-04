import { test } from "node:test";
import assert from "node:assert/strict";
import { isAllowed, retryAfter } from "../src/policy.ts";
import { cleanURL } from "../src/urls.ts";
import { contentHash, extract } from "../src/document.ts";
import { readFile } from "node:fs/promises";
test("links resolve relative to the page, lose fragments and tracking, keep pagination", () => {
  assert.equal(cleanURL("../catalog?page=2&utm_source=ad#top", "https://EXAMPLE.ORG:443/items/1"), "https://example.org/catalog?page=2");
  assert.equal(cleanURL("javascript:void(0)", "https://example.org"), null);
  assert.equal(cleanURL("https://user@example.org", "https://example.org"), null);
});
test("robots rules apply the matching group, specific rule and allow on ties", async () => {
  const rules = await readFile("tests/robots.txt", "utf8");
  assert.equal(isAllowed(rules, "https://shop/private/stock"), false);
  assert.equal(isAllowed(rules, "https://shop/private/public-package"), true);
  assert.equal(isAllowed(rules, "https://shop/bag.pdf"), false);
  assert.equal(isAllowed(rules, "https://shop/bag.pdf?ref=1"), true);
  assert.equal(isAllowed(rules, "https://shop/private/stock", "OtherBot"), true);
});
test("Retry-After supports seconds and HTTP dates", () => {
  assert.equal(retryAfter("3"), 3000);
  assert.equal(retryAfter("Wed, 21 Oct 2015 07:28:00 GMT", Date.UTC(2015, 9, 21, 7, 27, 59)), 1000);
  assert.equal(retryAfter(null), 0);
});
test("cleaned hash ignores scripts and changes when the version changes", async () => {
  const html = await readFile("fixtures/package.html", "utf8");
  const doc = await extract(html, "http://fixtures/package.html");
  assert.equal(contentHash(doc), contentHash(await extract(html.replace("</main>", "<script>1+2</script></main>"), "http://fixtures/package.html")));
  assert.notEqual(contentHash(doc), contentHash(await extract(html.replace("1.0.0", "1.1.0"), "http://fixtures/package.html")));
});
