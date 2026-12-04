import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanURL } from "../src/urls.ts";

test("normalization removes adjacent and repeated tracking keys without dropping pagination", () => {
  assert.equal(cleanURL("/products?utm_source=a&utm_medium=b&fbclid=c&utm_source=d&page=2#sizes", "https://shop.test"), "https://shop.test/products?page=2");
});
