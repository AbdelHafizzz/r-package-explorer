// Isolated database only. Synthetic model failures test queue recovery, without modifying the corpus.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { pool, configure, boss, transaction } from "../src/store.ts";
import { contentHash, type Content } from "../src/document.ts";
import { chunkSettings } from "../src/chunking.ts";
import { hashModelInput } from "../src/model-provider.ts";
import { modelConfiguration } from "../src/phase2-jobs.ts";
import { enqueueModelRequest } from "../src/phase2-requests.ts";
import { applyRepair } from "../src/corpus-preparation.ts";
import { randomUUID } from "node:crypto";
import { indexPage } from "../src/indexing.ts";

if (process.env.POSTGRES_DB !== "phase2_step4_check") throw new Error("Use isolated phase2_step4_check database");
let calls = 0, failing = true;
const digest = "4".repeat(64);
const server = createServer(async (req,res) => {
  res.setHeader("content-type","application/json");
  if (req.url === "/api/tags") return void res.end(JSON.stringify({models:[{name:"nomic-embed-text:latest",digest}]}));
  let body=""; for await (const part of req) body+=part;
  calls++;
  if (failing && JSON.parse(body).input.includes("FAIL_INDEX")) return void res.writeHead(503).end();
  await delay(40);
  res.end(JSON.stringify({embeddings:[[1,0.5,0.25]],prompt_eval_count:10}));
});
await new Promise<void>(resolve=>server.listen(0,"127.0.0.1",resolve));
const address=server.address(); assert.ok(address && typeof address!=="string");
process.env.OLLAMA_BASE_URL=`http://127.0.0.1:${address.port}`;
process.env.MODEL_RETRY_DELAY_SECONDS="1";
process.env.MODEL_WORKER_CONCURRENCY="3";
let worker: ReturnType<typeof spawn> | undefined, log="";
const configs: string[]=[];
const doc=(text:string):Content=>({title:"Fixture",blocks:[{type:"p",text}],fields:{},links:[]});
async function save(pageId:string|null, text:string, url="https://r-pkg.org/pkg/StepFourFixture") {
  return transaction(async c=> {
    const p=pageId ? (await c.query("SELECT id,version,hash FROM pages WHERE id=$1 FOR UPDATE",[pageId])).rows[0] :
      (await c.query("INSERT INTO pages(url,site) VALUES($1,'metacran') RETURNING id,version,hash",[url])).rows[0];
    const d=doc(text),hash=contentHash(d);
    if(p.hash===hash)return p.id;
    await c.query(`INSERT INTO versions(page_id,version,title,blocks,fields,links,hash) VALUES($1,$2,$3,$4,'{}','[]',$5)`,
      [p.id,p.version+1,d.title,JSON.stringify(d.blocks),hash]);
    await c.query("UPDATE pages SET version=$2,hash=$3 WHERE id=$1",[p.id,p.version+1,hash]);
    return p.id;
  });
}
async function until(check:()=>Promise<boolean>,label:string) {
  const deadline=Date.now()+90000;
  while(Date.now()<deadline) { if(await check())return; await delay(250); }
  throw new Error(label+": "+log);
}
const status=async(id:string,value:string)=>Number((await pool.query(
  "SELECT count(*) FROM phase2_current_index_status WHERE page_id=$1 AND status=$2",[id,value])).rows[0].count)===2;
const count=async(sql:string,args:unknown[]=[])=>Number((await pool.query(sql,args)).rows[0].count);
try {
  await configure();
  for(const [name,chunking] of Object.entries(chunkSettings)) {
    const configuration={chunking,model:modelConfiguration(),embeddingDigest:digest};
    const hash=hashModelInput(configuration);configs.push(hash);
    await pool.query("INSERT INTO phase2_index_configs(hash,name,configuration,active) VALUES($1,$2,$3,true)",[hash,name,configuration]);
  }
  const a=await save(null,"Alpha depends on Beta. Stable evidence."), b=await save(null,"Beta is licensed under MIT.","https://r-pkg.org/pkg/StepFourOther");
  // Simulate removal after chunking committed but before any child embedding ran.
  const interrupted=await save(null,"Evidence restored before embedding.","https://r-pkg.org/pkg/StepFourInterrupted");
  const pin=(await pool.query("SELECT version,hash FROM pages WHERE id=$1",[interrupted])).rows[0];
  for(const hash of configs) await transaction(c=>indexPage(c,{pageId:interrupted,configHash:hash,
    _documentVersion:pin.version,_documentHash:pin.hash}));
  await pool.query("UPDATE pages SET removed=true WHERE id=$1",[interrupted]);
  worker=spawn(process.execPath,["--experimental-strip-types","src/worker.ts"],{env:process.env,stdio:["ignore","pipe","pipe"]});
  worker.stdout?.on("data",b=>{log+=b;});worker.stderr?.on("data",b=>{log+=b;});
  await until(async()=>await status(a,"ready") && await status(b,"ready"),"initial indexing");
  assert.equal(calls,2,"same text across configurations shares embedding cache");
  await until(async()=>await count(`SELECT count(*) FROM phase2_requests r JOIN phase2_chunks c ON c.id=(r.payload->>'chunkId')::uuid
    WHERE r.kind='embed_chunk' AND c.page_id=$1 AND r.result->>'stage'='superseded'`,[interrupted])===2,"removed child skipped");
  await pool.query("UPDATE pages SET removed=false WHERE id=$1",[interrupted]);
  await until(()=>status(interrupted,"ready"),"restore superseded child jobs");
  assert.equal(calls,3);
  const initialCalls=calls;
  const beforeChunks=await count("SELECT count(*) FROM phase2_chunks");
  await save(a,"Alpha depends on Beta. Stable evidence.");
  await delay(2500);
  assert.equal(calls,initialCalls); assert.equal(await count("SELECT count(*) FROM phase2_chunks"),beforeChunks);
  const request=await enqueueModelRequest({kind:"index_page",payload:{pageId:a,configHash:configs[0]},cacheIdentity:{check:"rerun"}});
  await until(async()=>Boolean((await pool.query("SELECT 1 FROM phase2_requests WHERE id=$1 AND status='succeeded'",[request.id])).rowCount),"rerun");
  await boss.send("phase2-model",{requestId:request.id}); await delay(2000);assert.equal(calls,initialCalls);
  const otherChunks=(await pool.query("SELECT id FROM phase2_chunks WHERE page_id=$1 ORDER BY id",[b])).rows;
  await save(a,"Alpha now depends on Gamma. Stable evidence.");
  assert.equal(await count("SELECT count(*) FROM phase2_current_chunks WHERE page_id=$1",[a]),0);
  assert.ok(await status(a,"pending"));
  await until(()=>status(a,"ready"),"changed page");assert.equal(calls,initialCalls+1);
  assert.deepEqual((await pool.query("SELECT id FROM phase2_chunks WHERE page_id=$1 ORDER BY id",[b])).rows,otherChunks);
  assert.equal(await count("SELECT count(*) FROM phase2_current_chunks WHERE page_id=$1 AND document_version=1",[a]),0);
  await pool.query("UPDATE pages SET removed=true WHERE id=$1",[a]);
  assert.ok(await status(a,"excluded"));assert.equal(await count("SELECT count(*) FROM phase2_current_chunks WHERE page_id=$1",[a]),0);
  await pool.query("UPDATE pages SET removed=false WHERE id=$1",[a]);
  await until(()=>status(a,"ready"),"restored page");assert.equal(calls,initialCalls+1);
  await save(a,"FAIL_INDEX new evidence.");
  await until(()=>status(a,"failed"),"failed embeddings");
  assert.equal(await count("SELECT count(*) FROM phase2_current_chunks WHERE page_id=$1",[a]),0);
  failing=false;
  for(const hash of configs) await enqueueModelRequest({kind:"index_page",payload:{pageId:a,configHash:hash},cacheIdentity:{check:"recover"}});
  await until(()=>status(a,"ready"),"recover failed indexing");
  const listing=await save(null,"Discovery only.","https://rdrr.io/find/");
  await until(()=>status(listing,"excluded"),"listing exclusion");
  assert.equal(await count("SELECT count(*) FROM phase2_chunks WHERE page_id=$1",[listing]),0);
  // A repair selected before a crawl must not overwrite the crawl's new version.
  const selected=(await pool.query("SELECT id,url,version,hash,NULL::bigint AS raw_id FROM pages WHERE id=$1",[b])).rows[0];
  const repaired={...doc("Version 1.0. License MIT. Repaired metadata."),fields:{package:"StepFourOther",version:"1.0",license:"MIT"}};
  await save(b,"A concurrent crawl changed this document.");
  const conflict=await transaction(c=>applyRepair(c,selected,repaired,randomUUID(),digest));
  assert.equal(conflict.outcome,"conflict");
  assert.equal((await pool.query("SELECT version FROM pages WHERE id=$1",[b])).rows[0].version,selected.version+1);
  const current=(await pool.query("SELECT id,url,version,hash,NULL::bigint AS raw_id FROM pages WHERE id=$1",[b])).rows[0];
  const client=await pool.connect();
  try {
    await client.query("BEGIN");
    const changed=await applyRepair(client,current,repaired,randomUUID(),digest);assert.equal(changed.outcome,"changed");
    assert.equal(Number((await client.query("SELECT count(*) FROM phase2_index_outbox WHERE page_id=$1 AND document_version=$2",[b,current.version+1])).rows[0].count),2);
    await client.query("ROLLBACK");
  } finally { client.release(); }
  assert.equal(await count("SELECT count(*) FROM phase2_index_outbox WHERE page_id=$1 AND document_version=$2",[b,current.version+1]),0);
  const quarantined=await transaction(c=>applyRepair(c,current,{...repaired,fields:{...repaired.fields,license:"Unsupported claim"}},randomUUID(),digest));
  assert.equal(quarantined.outcome,"quarantined");
  console.log(JSON.stringify({status:"passed",configurations:2,unchangedNoWork:true,rerunNoModelCalls:true,
    changedPageOnly:true,oldVersionsHidden:true,removedHidden:true,restoreUsesCache:true,failedIndexHidden:true,
    failedEmbeddingRecovery:true,discoveryExcluded:true,repairConcurrentVersionProtected:true,
    repairOutboxAtomic:true,invalidRepairQuarantined:true,restoreBeforeEmbedding:true,
    modelCalls:calls,backend:"mock",database:process.env.POSTGRES_DB}));
} finally {
  worker?.kill("SIGTERM");
  if(worker) await new Promise<void>(resolve=> { const timer=setTimeout(()=>{worker?.kill("SIGKILL");resolve();},5000);
    worker!.once("exit",()=>{clearTimeout(timer);resolve();}); });
  await boss.stop();await pool.end();server.closeAllConnections();server.close();
}
