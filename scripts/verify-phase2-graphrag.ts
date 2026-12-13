import assert from "node:assert/strict";
import {mkdir,writeFile} from "node:fs/promises";
import {setTimeout as delay} from "node:timers/promises";
import {pool,transaction} from "../src/store.ts";
import {graphNeighborhood,graphState,resolveGraphEntities} from "../src/graph-retrieval.ts";
try {
  const configHash=(await pool.query("SELECT index_config_hash FROM phase2_graph_configs WHERE active LIMIT 1")).rows[0]?.index_config_hash;
  assert.ok(configHash,"Build the graph sample first");
  const scope={configHash,sites:["cran","rdrr","metacran"]};
  const graph=await transaction(async c=>{
    const seeds=await resolveGraphEntities(c,"abctools",scope);assert.equal(seeds.length,1);
    const value=await graphNeighborhood(c,seeds,scope,2,["DEPENDS_ON","PROVIDES_FUNCTION"],"outgoing");
    assert.ok(value.edges.some(e=>e.type==="PROVIDES_FUNCTION"&&e.depth===2));
    assert.ok(value.edges.some(e=>e.type==="DEPENDS_ON"&&e.depth===1));
    const filtered=await graphNeighborhood(c,seeds,{...scope,sites:["cran"]},6,null,"both");
    assert.ok(filtered.edges.every(e=>e.evidence.every(p=>p.site==="cran")));
    assert.ok(filtered.edges.length<=240);
    const single=await graphNeighborhood(c,seeds,scope,1,["DEPENDS_ON","PROVIDES_FUNCTION"],"outgoing");
    assert.ok(!single.edges.some(e=>e.type==="PROVIDES_FUNCTION"));
    assert.deepEqual(await resolveGraphEntities(c,"notabctools",scope),[]);
    assert.ok(!(await graphState(c,scope)).pending);
    return value;
  });
  const base=process.env.API_BASE_URL||"http://api:3000";
  const login=await fetch(base+"/login",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({role:"viewer",password:process.env.VIEWER_PASSWORD})});
  assert.equal(login.status,200);const {token}=await login.json() as {token:string};
  const headers={authorization:`Bearer ${token}`,"content-type":"application/json"};
  const question="Give one example of a function provided by a package that abctools depends on, and name that dependency package. Cite both the dependency and function evidence.";
  const start=await fetch(base+"/ask",{method:"POST",headers,body:JSON.stringify({question,mode:"graph",configHash,depth:2})});
  assert.equal(start.status,202,await start.clone().text());const job=await start.json() as {statusUrl:string};
  let result:any;
  for(let i=0;i<180;i++) {
    const r=await (await fetch(base+job.statusUrl,{headers})).json() as any;
    assert.ok(!["failed","stale"].includes(r.status),JSON.stringify(r));
    if(r.status==="succeeded"){result=r;break;}await delay(1000);
  }
  assert.ok(result,"Answer timed out");assert.equal(result.result.refused,false,JSON.stringify(result));
  assert.equal(result.result.mode,"graph");assert.match(result.result.answer,/abind/i);
  assert.match(result.result.answer,/afill|adrop|acorn|asub/i);
  assert.ok(new Set(result.result.citations.map((c:any)=>c.sourceUrl)).size>=2);
  assert.ok(result.result.subgraph.edges.some((e:any)=>e.depth===2&&e.type==="PROVIDES_FUNCTION"));
  for(const citation of result.result.citations) {
    const row=(await pool.query("SELECT content,source_url FROM phase2_current_chunks WHERE id=$1",[citation.chunkId])).rows[0];
    assert.equal(Array.from(row.content).slice(citation.spanStart,citation.spanEnd).join(""),citation.quote);
    assert.equal(row.source_url,citation.sourceUrl);
  }
  // Roll back graph mutation: graph-only changes must invalidate completed graph answers.
  const c=await pool.connect();
  try {await c.query("BEGIN");const before=await graphState(c,scope);
    await c.query("DELETE FROM phase2_graph_evidence WHERE id=$1",[graph.edges[0].evidence[0].id]);
    assert.notEqual((await graphState(c,scope)).signature,before.signature);
  } finally {await c.query("ROLLBACK");c.release();}
  const report={status:"passed",twoHopAcrossPages:true,siteFilters:true,depthBounds:true,evidenceSpans:true,graphFreshnessSignature:true,graph,result};
  await mkdir("artifacts/step7",{recursive:true});await writeFile("artifacts/step7/live.json",JSON.stringify(report,null,2)+"\n");
  console.log(JSON.stringify({status:report.status,answer:result.result.answer,citations:result.result.citations.map((c:any)=>c.sourceUrl),edges:graph.edges.length}));
} finally {await pool.end();}
