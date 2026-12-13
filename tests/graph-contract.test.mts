import { test } from "node:test";
import assert from "node:assert/strict";
import { validateGraphCandidates } from "../src/graph-contract.ts";

const content = "😀 Alpha version 1.4-8. License: MIT. Author: Jane Doe [aut].";
const evidence = {quote:"Alpha version 1.4-8.",spanStart:2,spanEnd:22};
const candidates = () => ({nodes:[
  {id:"p",type:"Package",name:"Alpha",props:{ecosystem:"R",package_name:"Alpha"},...evidence},
  {id:"v",type:"Release",name:"1.4-8",props:{package_key:"R:Alpha",version:"1.4-8"},...evidence}
],edges:[{type:"HAS_RELEASE",source:"p",target:"v",props:{},...evidence}]});
const validate = (value: unknown) => validateGraphCandidates(JSON.stringify(value),content);

test("graph validation preserves exact versions and code-point provenance", () => {
  const v = validate(candidates());
  assert.equal(v.nodes[1].props.version,"1.4-8");
  assert.equal(v.edges[0].quote,[...content].slice(v.edges[0].spanStart,v.edges[0].spanEnd).join(""));
  assert.deepEqual(validate({nodes:[],edges:[]}),{nodes:[],edges:[]});
});
test("graph rejects injected identities, source URLs, properties and free-form relationships", () => {
  for (const mutate of [
    v => { v.nodes[0].canonical_key="attacker"; },
    v => { v.nodes[0].sourceUrl="https://attacker.invalid"; },
    v => { v.nodes[0].props.latest_version="999"; },
    v => { v.edges[0].type="REPLACES"; },
    v => { v.nodes[0].type="Organization"; },
    v => { v.edges[0].type="constructor"; }
  ]) { const v=candidates(); mutate(v); assert.throws(()=>validate(v)); }
});
test("graph rejects dangling, duplicate, incompatible and cross-package endpoints", () => {
  for (const mutate of [
    v => { v.edges[0].target="missing"; },
    v => { v.nodes[1].id="p"; },
    v => { v.edges[0].source="v"; },
    v => { v.nodes[1].props.package_key="R:Beta"; },
    v => { v.edges[0].type="DEPENDS_ON"; },
    v => { v.nodes[0].props.package_name="R"; }
  ]) { const v=candidates(); mutate(v); assert.throws(()=>validate(v)); }
});
test("graph rejects forged quotes, UTF-16 offsets and malformed payloads", () => {
  for (const mutate of [
    v => { v.edges[0].quote="Alpha version 9.0."; },
    v => { v.edges[0].spanStart=3; v.edges[0].spanEnd=23; },
    v => { v.nodes[0].spanStart=-1; },
    v => { v.nodes[0].spanEnd=2.5; }
  ]) { const v=candidates(); mutate(v); assert.throws(()=>validate(v)); }
  for (const v of [null,[],{}, {nodes:null,edges:[]}, {nodes:[],edges:{}}]) assert.throws(()=>validate(v));
});
test("graph validates ORCID checksum and explicit authorship role", () => {
  const value = {nodes:[candidates().nodes[0],{id:"person",type:"Person",name:"Jane Doe",
    props:{orcid:"0000-0002-1825-0097"},...evidence}],
    edges:[{type:"AUTHORED_BY",source:"p",target:"person",props:{role:"aut"},...evidence}]};
  assert.equal(validate(value).nodes[1].props.orcid,"0000-0002-1825-0097");
  value.nodes[1].props.orcid="0000-0002-1825-0098"; assert.throws(()=>validate(value));
  value.nodes[1].props.orcid="0000-0002-1825-0097";
  value.edges[0].props.role="cre"; assert.throws(()=>validate(value));
});
