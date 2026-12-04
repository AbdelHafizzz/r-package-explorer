import { test } from "node:test";
import assert from "node:assert/strict";
import { crawlDelay } from "../src/policy.ts";
test("robots crawl delay honors groups, repeated groups and decimal seconds", () => {
  assert.equal(crawlDelay("User-agent: *\r\nCrawl-delay: 5"), 5000);
  assert.equal(crawlDelay("User-agent: Other\nCrawl-delay: 50\nUser-agent: *\nCrawl-delay: 1.5"), 1500);
  assert.equal(crawlDelay("User-agent: *\nCrawl-delay: 5\nUser-agent: RPackageExplorerBot\nCrawl-delay: 2"), 2000);
  assert.equal(crawlDelay("User-agent: *\nCrawl-delay: 2\nUser-agent: *\nCrawl-delay: 5"), 5000);
  assert.equal(crawlDelay("User-agent: *\nCrawl-delay: nonsense"), 0);
});
