import { test } from "node:test";
import assert from "node:assert/strict";
import { redirectTarget } from "../src/redirects.ts";

test("redirects resolve relative locations and remove fragments", () => {
  assert.equal(redirectTarget("https://shop.test/products/old", "../new#sizes", "https://shop.test", new Set()), "https://shop.test/new");
});
test("redirects reject another origin, credentials, loops and excessive hops", () => {
  const current="https://shop.test/old", origin="https://shop.test";
  for(const target of ["https://other.test/new", "http://shop.test/new", "https://user@shop.test/new"]) {
    assert.throws(()=>redirectTarget(current,target,origin,new Set()));
  }
  assert.throws(()=>redirectTarget(current,"/old",origin,new Set([current])),/loop/);
  assert.throws(()=>redirectTarget(current,"/new",origin,new Set(["1","2","3","4","5","6"])),/Too many/);
  assert.throws(()=>redirectTarget(current,null,origin,new Set()),/Location/);
});
