import {test} from "node:test";
import assert from "node:assert/strict";
import {graphDepth,questionRelations} from "../src/graph-retrieval.ts";
import {parseRagInput} from "../src/rag-contract.ts";
test("graph depth is bounded and graph mode preserves the shared request contract",()=>{
  assert.equal(graphDepth(undefined),2);
  for(const depth of [0,7,1.5,"bad"])assert.throws(()=>graphDepth(depth));
  assert.equal(parseRagInput({question:"Which functions does abind provide?",mode:"graph",depth:2},"ask").mode,"graph");
  assert.throws(()=>parseRagInput({question:"q",mode:"graph"},"search"));
});
test("required dependencies never implicitly include suggestions",()=>{
  assert.deepEqual(questionRelations("Which functions do abctools dependencies provide?"),["DEPENDS_ON","PROVIDES_FUNCTION"]);
  assert.ok(!questionRelations("What license does abind use?").includes("SUGGESTS"));
  assert.ok(questionRelations("What packages does abind suggest?").includes("SUGGESTS"));
});
