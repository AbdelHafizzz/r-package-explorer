import { test } from "node:test";
import assert from "node:assert/strict";
import { chunkDocument, chunkSettings, eligiblePackage, authorMentions } from "../src/chunking.ts";
const url = "https://r-pkg.org/pkg/test";
const doc = (blocks) => ({ title: "test", blocks, fields: {}, links: [] });
test("eligibility excludes discovery, downloads, credentials and lookalike hosts", () => {
  for (const u of ["https://rdrr.io/find/?q=a", "https://rdrr.io/cran/a/file", "https://evil.test/pkg/a",
    "https://u@r-pkg.org/pkg/a", "https://r-pkg.org/pkg/a?x=1", "https://r-pkg.org:123/pkg/a"]) assert.equal(eligiblePackage(u), null);
  assert.equal(eligiblePackage("https://cran.r-project.org/web/packages/A.b/index.html"), "A.b");
});
test("headings retain hierarchy with missing levels and reset siblings", () => {
  const chunks = chunkDocument(doc([{ type:"h2",text:"Package" },{type:"h4",text:"Usage"},
    {type:"p",text:"Use it."},{type:"h2",text:"License"},{type:"p",text:"GPL-3."}]),url,chunkSettings.compact);
  assert.deepEqual(chunks[1].headingPath,["Package","Usage"]);
  assert.deepEqual(chunks[2].headingPath,["License"]);
});
test("table rows remain intact beyond budget; code splits retain exact source spans", () => {
  const input = doc([{type:"table",rows:[["Imports", "x".repeat(250)],["License","MIT"]]},
    {type:"pre",text:"code\n".repeat(80)}]);
  const chunks = chunkDocument(input,url,{version:"blocks-v1",maxChars:100,overlapChars:20});
  assert.ok(chunks.some(c=>c.content === "Imports | "+"x".repeat(250) && c.sourceLocator.oversized));
  for(const chunk of chunks) for(const span of chunk.sourceLocator.spans) {
    let value = span.locator.reduce((v,k)=>v[k],input);
    if(Array.isArray(value)) value=value.join(" | ");
    assert.ok(chunk.content.includes(value.slice(span.start,span.end)));
  }
});
test("internal punctuation and long sentences never lose source characters", () => {
  const text = "Version 1.2.3 depends on A.b, C.d. " + "LongDependency ".repeat(100);
  const chunks=chunkDocument(doc([{type:"p",text}]),url,{version:"blocks-v1",maxChars:100,overlapChars:0});
  const spans=chunks.flatMap(c=>c.sourceLocator.spans);
  assert.equal(spans.map(s=>text.slice(s.start,s.end)).join(""),text);
});
test("sentence overlap is bounded and deterministic; sections do not leak", () => {
  const input=doc([{type:"p",text:("A sentence of forty-ish characters here. ").repeat(10)}]);
  const settings={version:"blocks-v1",maxChars:140,overlapChars:45};
  const chunks=chunkDocument(input,url,settings);
  assert.ok(chunks.length>1);
  assert.ok(chunks.every(c=>c.content.length<=140));
  assert.equal(chunks[0].sourceLocator.spans.at(-1).start,chunks[1].sourceLocator.spans[0].start);
  assert.deepEqual(chunks,chunkDocument(input,url,settings));
});
test("METACRAN boilerplate is removed only in derived input and authors retain locators", () => {
  const input=doc([{type:"p",text:"Read R links for package instructions."},{type:"h2",text:"R links"},
    {type:"p",text:"R homepage"},{type:"h2",text:"Usage"},{type:"p",text:"Useful code."}]);
  const chunks=chunkDocument(input,url,chunkSettings.compact);
  assert.ok(chunks[0].content.includes("package instructions"));
  assert.ok(!chunks.some(c=>c.content.includes("R homepage")));
  assert.ok(chunks.some(c=>c.content.includes("Useful code")));
  assert.equal(input.blocks.length,5);
  input.fields={authors:"Zoë",author:"Joe"};
  assert.deepEqual(authorMentions(input).map(x=>x.locator),[["fields","author"],["fields","authors"]]);
});
