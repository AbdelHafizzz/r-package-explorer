import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRagInput, reciprocalRankFusion, lexicalTerms, validateDraft, supportedDraft } from "../src/rag-contract.ts";

const evidence = [{evidenceId:"E1",chunkId:"chunk",pageId:"1",documentVersion:2,documentHash:"hash",
  sourceUrl:"https://r-pkg.org/pkg/alpha",site:"metacran",content:"😀 Version: | 1.2.3\nLicense: | MIT",title:"alpha"}];
const answer = () => ({answerable:true,claims:[{text:"Alpha version is 1.2.3.",citations:[{evidenceId:"E1",quote:"Version: | 1.2.3"}]}]});
test("RRF adds independent rank contributions and resolves ties deterministically",()=>{
  const fused=reciprocalRankFusion(["b","a","b"],["a","c"]);
  assert.equal(fused[0].id,"a");assert.equal(fused[0].score,1/62+1/61);
  assert.equal(fused[1].id,"b");assert.equal(fused[1].keywordRank,1);
  assert.equal(fused[2].vectorRank,2);
  assert.deepEqual(reciprocalRankFusion(["b"],["a"]).map(x=>x.id),["a","b"]);
});
test("inputs restrict mode, configuration, sites and work size",()=>{
  assert.deepEqual(parseRagInput({question:" q ",sites:["cran","cran"]},"search").sites,["cran"]);
  assert.equal(parseRagInput({question:"q"},"search").limit,5);
  for(const value of [{question:" "},{question:"q",mode:"unknown"},{question:"q",sites:["evil"]},
    {question:"q",limit:99},{question:"q",configHash:"bad"},{question:"q",sites:"cran"}]) assert.throws(()=>parseRagInput(value,"ask"));
  assert.deepEqual(lexicalTerms("What version of A.b is reported by the stored CRAN page?"),["version","a.b","cran"]);
});
test("citation URLs and Unicode spans derive only from retrieved evidence",()=>{
  const result=validateDraft(JSON.stringify(answer()),evidence);
  const ref=result.claims[0].citations[0];
  assert.equal(ref.sourceUrl,evidence[0].sourceUrl);assert.equal(ref.documentVersion,2);
  assert.equal(ref.spanStart,2);
  assert.equal([...evidence[0].content].slice(ref.spanStart,ref.spanEnd).join(""),ref.quote);
  assert.equal(ref.offsetUnit,"unicode_code_points");
});
test("fabricated IDs, quotes, URLs, uncited claims and schema additions fail closed",()=>{
  const cases=[];
  let v=answer();v.claims[0].citations[0].evidenceId="E99";cases.push(v);
  v=answer();v.claims[0].citations[0].quote="Version 9.0";cases.push(v);
  v=answer();v.claims[0].citations=[];cases.push(v);
  v=answer();v.claims[0].citations[0].url="https://evil.test";cases.push(v);
  v=answer();v.answer="Uncited fact";cases.push(v);
  v=answer();v.claims[0].text="Fact [1]";cases.push(v);
  for(const bad of cases) assert.throws(()=>validateDraft(JSON.stringify(bad),evidence));
  assert.throws(()=>validateDraft("```json\n{}\n```",evidence));
});
test("refusals expose no claims and semantic checks must approve every claim and the question",()=>{
  assert.deepEqual(validateDraft('{"answerable":false,"claims":[]}',evidence),{answerable:false,claims:[]});
  assert.throws(()=>validateDraft(JSON.stringify({...answer(),answerable:false}),evidence));
  const draft=validateDraft(JSON.stringify(answer()),evidence);
  assert.equal(supportedDraft('{"answersQuestion":true,"supportedClaimIds":["C1"]}',draft),true);
  for(const text of ['{}','not JSON','{"answersQuestion":false,"supportedClaimIds":["C1"]}',
    '{"answersQuestion":true,"supportedClaimIds":["C99"]}','{"answersQuestion":true,"supportedClaimIds":[]}']) {
    assert.equal(supportedDraft(text,draft),false);
  }
});
