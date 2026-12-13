// Measured end-to-end examples, not the full Step 9 evaluation.
import assert from "node:assert/strict";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { pool } from "../src/store.ts";
import type { Citation } from "../src/rag-contract.ts";
const base=process.env.API_BASE_URL || "http://api:3000";
let token="";
const records: unknown[]=[];
try {
  const login=await fetch(base+"/login",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({role:"viewer",password:process.env.VIEWER_PASSWORD})});
  assert.equal(login.status,200);token=((await login.json()) as {token:string}).token;
  const headers={authorization:`Bearer ${token}`,"content-type":"application/json"};
  const questions=JSON.parse(await readFile("eval/questions.json","utf8"));
  const ids=process.argv.slice(2).length ? process.argv.slice(2) : ["sf01","ms01","ms04","ua01","ua02","ua03","ua04"];
  for(const id of ids) {
    const q=questions.questions.find((q:{id:string})=>q.id===id);assert.ok(q);
    const start=Date.now();
    const submitted=await fetch(base+"/ask",{method:"POST",headers,body:JSON.stringify({question:q.question,sites:q.site_filter,mode:"rag",configHash:process.env.RAG_DEMO_CONFIG || undefined})});
    assert.equal(submitted.status,202);
    const job=await submitted.json() as {id:string;statusUrl:string};
    const deadline=Date.now()+10*60_000;
    let result;
    while(Date.now()<deadline) {
      const response=await fetch(base+job.statusUrl,{headers});assert.equal(response.status,200);
      const r=await response.json() as {status:string;error:string;result:any;generationAttempts:number;validationFailures:number};
      if(["failed","stale"].includes(r.status))throw new Error(JSON.stringify(r));
      if(r.status==='succeeded'){result=r;break;}
      await delay(1000);
    }
    assert.ok(result,"Question timed out");
    assert.equal(result.result.refused,q.category==="unanswerable",`${id}: answer/refusal expectation`);
    if(q.category==="multi_source")assert.ok(new Set((result.result.citations as Citation[]).map(c=>c.site)).size>=2);
    if(id==="sf01")assert.match(result.result.answer,/1\.1\.8/);
    if(id==="ms01"){assert.match(result.result.answer,/1\.1\.8/);assert.match(result.result.answer,/1\.1\.7/);}
    if(id==="ms04")assert.match(result.result.answer,/GPL-3/);
    for(const citation of result.result.citations as Citation[]) {
      const chunk: {source_url:string;content:string}=(await pool.query("SELECT * FROM phase2_current_chunks WHERE id=$1",[citation.chunkId])).rows[0];
      assert.ok(chunk);assert.equal(chunk.source_url,citation.sourceUrl);
      assert.equal([...chunk.content].slice(citation.spanStart,citation.spanEnd).join(""),citation.quote);
    }
    const record={id,requestId:job.id,question:q.question,sites:q.site_filter,expectedAnswer:q.expected_answer,
      durationMs:Date.now()-start,...result};records.push(record);
    console.log(JSON.stringify({id,requestId:job.id,answer:result.result.answer,refused:result.result.refused,
      generationAttempts:result.generationAttempts,validationFailures:result.validationFailures,
      citations:result.result.citations.map((c:any)=>({url:c.sourceUrl,quote:c.quote})),
      retrieved:result.result.retrieval.results.map((e:any)=>({id:e.evidenceId,url:e.sourceUrl,score:e.score,content:e.content.slice(0,130)}))}));
    await mkdir("artifacts/step5",{recursive:true});
    await writeFile(process.env.RAG_DEMO_OUTPUT || "artifacts/step5/rag-demo.json",JSON.stringify({corpusRevision:questions.corpus_revision,scope:"Step 5 demonstration; not full evaluation",records},null,2)+"\n");
  }
} finally {
  if(token)await pool.query("DELETE FROM sessions WHERE token_hash=$1",[createHash("sha256").update(token).digest("hex")]);
  await pool.end();
}
