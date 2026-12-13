import assert from "node:assert/strict";
import {createServer} from "node:http";
import {spawn,type ChildProcess} from "node:child_process";
import {randomUUID} from "node:crypto";
import {setTimeout as delay} from "node:timers/promises";
import {pool,boss,configure,transaction} from "../src/store.ts";
import {hashModelInput} from "../src/model-provider.ts";
import {registerGraphConfig} from "../src/graph-extraction.ts";
import {contentHash,type Content} from "../src/document.ts";
import {runPhase2Job} from "../src/phase2-worker.ts";
import {graphNeighborhood,resolveGraphEntities} from "../src/graph-retrieval.ts";
if(!/^phase2_step6_check(?:_[a-z0-9]+)?$/.test(process.env.POSTGRES_DB||""))throw new Error("Use a fresh isolated phase2_step6_check database");
let calls=0,retries=0,fail=true,logs="";
const digest="6".repeat(64),children:ChildProcess[]=[];
const server=createServer(async(req,res)=>{
  res.setHeader("content-type","application/json");
  if(req.url==="/api/tags")return void res.end(JSON.stringify({models:[{name:"qwen2.5:7b",digest}]}));
  let body="";for await(const part of req)body+=part;
  const data=JSON.parse(JSON.parse(body).messages[1].content);calls++;
  if(data.chunk.includes("RETRY") && retries++===0)return void res.writeHead(503).end();
  if(data.chunk.includes("FAIL") && fail)return void res.writeHead(503).end();
  const facts=data.chunk.includes("BAD")?[{type:"INVENTED",name:"x",quote:"x"}]:data.chunk.includes("afill function")?
    [{type:"PROVIDES_FUNCTION",name:"afill",quote:"Alpha provides the afill function."}]:[];
  res.end(JSON.stringify({message:{content:JSON.stringify({facts})},prompt_eval_count:30,eval_count:20}));
});
await new Promise<void>(resolve=>server.listen(0,"127.0.0.1",resolve));
const address=server.address();assert.ok(address && typeof address!=="string");
process.env.OLLAMA_BASE_URL=`http://127.0.0.1:${address.port}`;process.env.MODEL_RETRY_DELAY_SECONDS="1";
const indexHash=hashModelInput("graph-test-index");
let graphHash="";
const fields=(name="Alpha",version="1.0")=>({package:name,version,license:"MIT",depends:"R (>= 4), Beta",author:"Dr. Jane Doe [aut]"});
const text="Alpha version 1.0. MIT. R (>= 4), Beta. Dr. Jane Doe [aut]. Alpha provides the afill function.";
async function seed(url:string,content:string,f:Record<string,string>,pageId?:string) {
  return transaction(async c=>{
    const doc:Content={title:f.package,blocks:[{type:"p",text:content}],fields:f,links:[]},hash=contentHash(doc);
    let version=1,id=pageId;
    if(id)version=(await c.query("SELECT version+1 AS v FROM pages WHERE id=$1",[id])).rows[0].v;
    else id=(await c.query("INSERT INTO pages(url,site,version) VALUES($1,'cran',0) RETURNING id",[url])).rows[0].id;
    await c.query("INSERT INTO versions(page_id,version,title,blocks,fields,links,hash) VALUES($1,$2,$3,$4,$5,'[]',$6)",[id,version,f.package,JSON.stringify(doc.blocks),f,hash]);
    await c.query("UPDATE pages SET version=$2,hash=$3,removed=false WHERE id=$1",[id,version,hash]);
    await c.query("UPDATE phase2_index_outbox SET dispatched_at=now() WHERE page_id=$1",[id]);
    await c.query(`INSERT INTO phase2_index_state(page_id,document_version,document_hash,config_hash,status) VALUES($1,$2,$3,$4,'ready')
      ON CONFLICT(page_id,document_version,config_hash) DO UPDATE SET status='ready'`,[id,version,hash,indexHash]);
    const chunk=randomUUID();
    await c.query(`INSERT INTO phase2_chunks(id,page_id,document_version,document_hash,config_hash,ordinal,content,content_hash,source_locator)
      VALUES($1,$2,$3,$4,$5,0,$6,$7,'{}')`,[chunk,id,version,hash,indexHash,content,hashModelInput(content)]);
    return {id:id!,chunk};
  });
}
async function until(check:()=>Promise<boolean>,label:string) {
  const end=Date.now()+120000;
  while(Date.now()<end){if(await check())return;await delay(200);}
  throw new Error(`${label}: ${logs}`);
}
async function state(chunk:string,status:string) {await until(async()=>
  (await pool.query("SELECT status FROM phase2_graph_state WHERE chunk_id=$1 AND config_hash=$2",[chunk,graphHash])).rows[0]?.status===status,`${chunk} ${status}`);}
const count=async(sql:string)=>Number((await pool.query(sql)).rows[0].count);
try {
  await configure();
  await pool.query("INSERT INTO phase2_index_configs(hash,name,configuration,active) VALUES($1,'compact','{}',true)",[indexHash]);
  const a=await seed("https://cran.r-project.org/web/packages/Alpha/index.html",text,fields());
  const b=await seed("https://rdrr.io/cran/Alpha/",text,fields());
  const bad=await seed("https://r-pkg.org/pkg/Bad","Bad BAD MIT",fields("Bad"));
  const retry=await seed("https://r-pkg.org/pkg/Retry","Retry RETRY MIT",fields("Retry"));
  const beta=await seed("https://r-pkg.org/pkg/Beta","Beta version 1.0. MIT. Depends: Alpha.",{...fields("Beta"),depends:"Alpha"});
  graphHash=await registerGraphConfig(indexHash);
  for(let i=0;i<2;i++){
    const child=spawn(process.execPath,["--experimental-strip-types","src/worker.ts"],{env:process.env,stdio:["ignore","pipe","pipe"]});
    children.push(child);child.stdout?.on("data",b=>{logs+=b;});child.stderr?.on("data",b=>{logs+=b;});
  }
  await state(a.chunk,"ready");await state(b.chunk,"ready");await state(bad.chunk,"rejected");await state(retry.chunk,"ready");
  await state(beta.chunk,"ready");
  process.env.PORT='3106';
  const apiChild=spawn(process.execPath,['--experimental-strip-types','src/api.ts'],{env:process.env,stdio:['ignore','pipe','pipe']});
  children.push(apiChild);apiChild.stdout?.on('data',b=>{logs+=b;});apiChild.stderr?.on('data',b=>{logs+=b;});
  const base='http://127.0.0.1:3106';
  await until(async()=>{try{return (await fetch(base+'/health')).ok;}catch{return false;}},'graph API startup');
  assert.equal((await fetch(base+'/graph/nodes?q=Alpha')).status,401);
  const login=await fetch(base+'/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({role:'viewer',password:process.env.VIEWER_PASSWORD})});
  assert.equal(login.status,200);const token=(await login.json() as {token:string}).token;
  const headers={authorization:`Bearer ${token}`,'content-type':'application/json'};
  const nodesResponse=await fetch(base+'/graph/nodes?q=Alpha',{headers});assert.equal(nodesResponse.status,200);
  const nodes=await nodesResponse.json() as {nodes:{id:string}[]};assert.ok(nodes.nodes.length);
  const nodeId=nodes.nodes[0].id;
  assert.equal((await fetch(base+`/graph/nodes/${nodeId}/neighbors?depth=2`,{headers})).status,200);
  assert.equal((await fetch(base+`/graph/nodes/${nodeId}/neighbors?depth=7`,{headers})).status,400);
  assert.equal((await fetch(base+'/graph/nodes?q=Alpha&site=invalid',{headers})).status,400);
  assert.equal((await fetch(base+'/graph/nodes/00000000-0000-0000-0000-000000000000/neighbors',{headers})).status,404);
  assert.equal((await fetch(base+'/crawls',{method:'POST',headers,body:'{}'})).status,403);
  await transaction(async c=>{
    const scope={configHash:indexHash,sites:["cran","rdrr","metacran"]};
    const seeds=await resolveGraphEntities(c,"Beta",scope);assert.equal(seeds.length,1);
    const graph=await graphNeighborhood(c,seeds,scope,6,["DEPENDS_ON","PROVIDES_FUNCTION"],"outgoing");
    assert.ok(graph.edges.some(e=>e.type==='PROVIDES_FUNCTION'&&e.depth===2));
    assert.ok(graph.edges.length<=4,"cycle traversal terminates without path explosion");
    assert.ok(graph.edges.every(e=>e.evidence.length>0&&e.evidence.length<=3));
    const shallow=await graphNeighborhood(c,seeds,scope,1,["DEPENDS_ON","PROVIDES_FUNCTION"],"outgoing");
    assert.ok(!shallow.edges.some(e=>e.type==='PROVIDES_FUNCTION'));
  });
  assert.equal(retries,2);
  assert.equal(await count("SELECT count(*) FROM phase2_current_graph_edges WHERE type='PROVIDES_FUNCTION'"),1);
  assert.equal(await count("SELECT count(*) FROM phase2_current_graph_nodes WHERE canonical_key='R'"),0);
  assert.ok(await count("SELECT count(*) FROM phase2_graph_merges")>0);
  assert.ok(await count("SELECT count(*) FROM phase2_current_graph_aliases WHERE alias='Dr. Jane Doe'")>0);
  assert.equal((await pool.query("SELECT count(*)::int AS count FROM phase2_graph_evidence WHERE chunk_id=$1 AND method='llm'",[bad.chunk])).rows[0].count,0);
  assert.ok((await pool.query("SELECT count(*)::int AS count FROM phase2_graph_evidence WHERE chunk_id=$1 AND method='selector'",[bad.chunk])).rows[0].count>0);
  const requests=(await pool.query("SELECT request_id FROM phase2_graph_state WHERE chunk_id=ANY($1::uuid[]) ORDER BY chunk_id",[[a.chunk,b.chunk]])).rows;
  assert.equal(requests[0].request_id,requests[1].request_id,"identical chunks reuse queued model result");
  const beforeCalls=calls,beforeCount=await count("SELECT count(*) FROM phase2_graph_evidence");
  await Promise.all([runPhase2Job(requests[0].request_id,2),runPhase2Job(requests[0].request_id,2)]);
  assert.equal(calls,beforeCalls);assert.equal(await count("SELECT count(*) FROM phase2_graph_evidence"),beforeCount);
  const changed=await seed("unused","Alpha version 2.0. MIT. R (>= 4), Beta. Jane Doe [aut].",fields("Alpha","2.0"),a.id);
  assert.equal((await pool.query("SELECT count(*)::int AS count FROM phase2_current_graph_evidence WHERE chunk_id=$1",[a.chunk])).rows[0].count,0);
  await state(changed.chunk,"ready");
  assert.equal(await count("SELECT count(*) FROM phase2_current_graph_edges WHERE type='PROVIDES_FUNCTION'"),1,"independent source retains fact");
  await pool.query("UPDATE pages SET removed=true WHERE id=$1",[b.id]);
  assert.equal(await count("SELECT count(*) FROM phase2_current_graph_edges WHERE type='PROVIDES_FUNCTION'"),0,"removal hides fact immediately");
  await until(async()=>await count("SELECT count(*) FROM phase2_graph_edges WHERE type='PROVIDES_FUNCTION'")===0,"physical pruning");
  const restoreCalls=calls;
  await transaction(async c=>{
    await c.query("UPDATE pages SET removed=false WHERE id=$1",[b.id]);
    // Restoration would ordinarily re-index; this fixture retains its already verified chunks.
    await c.query("UPDATE phase2_index_outbox SET dispatched_at=now() WHERE page_id=$1",[b.id]);
    await c.query("UPDATE phase2_index_state SET status='ready' WHERE page_id=$1",[b.id]);
  });
  await state(b.chunk,"ready");assert.equal(calls,restoreCalls,"restoration uses content/config cache");
  assert.equal(await count("SELECT count(*) FROM phase2_current_graph_edges WHERE type='PROVIDES_FUNCTION'"),1);
  const broken=await seed("https://r-pkg.org/pkg/Failure","Failure FAIL MIT",fields("Failure"));
  await state(broken.chunk,"failed");fail=false;
  await pool.query("UPDATE phase2_graph_state SET status='queued' WHERE chunk_id=$1",[broken.chunk]);
  await state(broken.chunk,"ready");
  assert.equal(await count(`SELECT count(*) FROM phase2_current_graph_evidence e JOIN phase2_chunks c ON c.id=e.chunk_id
    WHERE substring(c.content FROM e.span_start+1 FOR e.span_end-e.span_start)<>e.quote`),0);
  console.log(JSON.stringify({status:"passed",workers:2,queuedExtraction:true,duplicateDelivery:true,cacheReuse:true,
    invalidOutputRejected:true,providerRetry:true,terminalFailureRecovery:true,currentEvidenceOnly:true,
    independentSupportPreserved:true,unsupportedEdgesPruned:true,restoreUsesCache:true,calls}));
} finally {
  for(const child of children)child.kill("SIGTERM");
  await Promise.all(children.map(child=>new Promise<void>(resolve=>{
    if(child.exitCode!==null)return resolve();const timer=setTimeout(()=>{child.kill("SIGKILL");resolve();},5000);
    child.once("exit",()=>{clearTimeout(timer);resolve();});
  })));
  await boss.stop();await pool.end();server.closeAllConnections();server.close();
}
