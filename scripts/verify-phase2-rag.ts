// Full API/worker pipeline in a fresh isolated database, using a deterministic fake provider.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { pool, configure, boss, transaction } from "../src/store.ts";
import { hashModelInput } from "../src/model-provider.ts";
import { modelConfiguration, embeddingInput } from "../src/phase2-jobs.ts";
import { contentHash, searchableText, type Content } from "../src/document.ts";
import { chunkSettings } from "../src/chunking.ts";

if(!/^phase2_step5_check(?:_[a-z0-9]+)?$/.test(process.env.POSTGRES_DB||""))throw new Error("Use a fresh isolated phase2_step5_check database");
const digest="5".repeat(64),calls={embeddings:0,generation:0,verification:0};
let retryCalls=0, log="", failingProvider=true;
const children:ChildProcess[]=[];
const server=createServer(async(req,res)=>{
  res.setHeader("content-type","application/json");
  if(req.url==="/api/tags")return void res.end(JSON.stringify({models:[
    {name:"nomic-embed-text:latest",digest},{name:"qwen2.5:7b",digest}]}));
  let body="";for await(const part of req)body+=part;
  const value=JSON.parse(body);
  if(req.url==="/api/embed") {
    calls.embeddings++;
    if(value.input.includes("RETRY") && retryCalls++===0)return void res.writeHead(503).end();
    return void res.end(JSON.stringify({embeddings:[value.input.includes("vectoronly")?[0,1,0]:[1,0,0]],prompt_eval_count:8}));
  }
  const data=JSON.parse(value.messages[1].content);
  const verify=value.messages[0].content.startsWith("You check");
  if(verify)calls.verification++;else calls.generation++;
  if(data.question.includes("FAIL_PROVIDER") && failingProvider)return void res.writeHead(503).end();
  let output;
  if(verify)output={answersQuestion:!data.question.includes("UNSUPPORTEDCLAIM"),supportedClaimIds:data.claims.map((c:{id:string})=>c.id)};
  else if(data.question.includes("UNSUPPORTED" ) && !data.question.includes("UNSUPPORTEDCLAIM")) output={answerable:false,claims:[]};
  else {
    const source=data.evidence.find((e:{content:string})=>e.content.includes("License: | MIT"));
    assert.ok(source,"Expected supporting source in test retrieval");
    let refs=[{evidenceId:source.evidenceId,quote:"License: | MIT"}];
    if(data.question.includes("CROSSSITE")) refs=data.evidence.filter((e:{content:string})=>e.content.includes("License: | MIT"))
      .map((e:{evidenceId:string})=>({evidenceId:e.evidenceId,quote:"License: | MIT"}));
    if(data.question.includes("BADID") && !data.validationFeedback)refs=[{evidenceId:"E999",quote:"License: | MIT"}];
    if(data.question.includes("BADQUOTE"))refs=[{evidenceId:source.evidenceId,quote:"License: | Invented"}];
    output={answerable:true,claims:[{text:data.question.includes("UNSUPPORTEDCLAIM")?"Alpha costs $999.":"Alpha uses the MIT license.",citations:refs}]};
  }
  res.end(JSON.stringify({message:{content:JSON.stringify(output)},prompt_eval_count:60,eval_count:30}));
});
await new Promise<void>(resolve=>server.listen(0,"127.0.0.1",resolve));
const address=server.address();assert.ok(address && typeof address!=="string");
process.env.OLLAMA_BASE_URL=`http://127.0.0.1:${address.port}`;
process.env.MODEL_RETRY_DELAY_SECONDS="1";
process.env.ADMIN_PASSWORD="step5-test-admin";process.env.VIEWER_PASSWORD="step5-test-viewer";
process.env.PORT="3105";
const base="http://127.0.0.1:3105";
const configs:string[]=[];
let modelKey="";
const pageIds:Record<string,string>={};
function launch(file:string){
  const child=spawn(process.execPath,["--experimental-strip-types",file],{env:process.env,stdio:["ignore","pipe","pipe"]});
  children.push(child);child.stdout?.on("data",b=>{log+=b;});child.stderr?.on("data",b=>{log+=b;});return child;
}
async function until(check:()=>Promise<boolean>,label:string){
  const end=Date.now()+90000;
  while(Date.now()<end){if(await check())return;await delay(150);}
  throw new Error(label+": "+log);
}
async function login(role="viewer"){
  const response=await fetch(base+"/login",{method:"POST",headers:{"content-type":"application/json"},
    body:JSON.stringify({role,password:role==="admin"?process.env.ADMIN_PASSWORD:process.env.VIEWER_PASSWORD})});
  assert.equal(response.status,200);return ((await response.json()) as {token:string}).token;
}
const headers=(token:string)=>({authorization:`Bearer ${token}`,"content-type":"application/json"});
async function submit(token:string,question:string,extra:Record<string,unknown>={}){
  const response=await fetch(base+"/ask",{method:"POST",headers:headers(token),body:JSON.stringify({question,...extra})});
  assert.equal(response.status,202,await response.clone().text());return await response.json() as {id:string;statusUrl:string};
}
async function poll(token:string,id:string){return await (await fetch(base+`/rag/requests/${id}`,{headers:headers(token)})).json() as any;}
async function done(token:string,id:string){
  let r:any;await until(async()=>{r=await poll(token,id);if(["failed","stale"].includes(r.status))throw new Error(JSON.stringify(r));return r.status==="succeeded";},"request completion");return r;
}
try {
  await configure();
  const model=modelConfiguration();
  modelKey=hashModelInput({provider:model.name,model:model.embeddingModel,digest,revision:model.revision+"/task-prefix-v1"});
  await pool.query("INSERT INTO phase2_embedding_models VALUES($1,'ollama',$2,$3,3,$4)",[modelKey,model.embeddingModel,digest,model.revision+"/task-prefix-v1"]);
  for(const [name,chunking] of Object.entries(chunkSettings)){
    const configuration={chunking,model,embeddingDigest:digest},hash=hashModelInput(configuration);configs.push(hash);
    await pool.query("INSERT INTO phase2_index_configs(hash,name,configuration,active) VALUES($1,$2,$3,false)",[hash,name,configuration]);
  }
  async function seed(site:string,url:string,text:string,vector:number[],removed=false){
    const d:Content={title:"Alpha",blocks:[{type:"p",text}],fields:{package:url.includes("Noise")?"Noise":"Alpha"},links:[]};
    const hash=contentHash(d);
    const page=(await pool.query("INSERT INTO pages(url,site,version,hash,removed,search_text,search_vector) VALUES($1,$2,1,$3,$4,$5,to_tsvector('simple',$5)) RETURNING id",[url,site,hash,removed,searchableText(d)])).rows[0];
    await pool.query("INSERT INTO versions(page_id,version,title,blocks,fields,links,hash) VALUES($1,1,$2,$3,$4,'[]',$5)",[page.id,d.title,JSON.stringify(d.blocks),d.fields,hash]);
    const inputHash=hashModelInput(embeddingInput(model.embeddingModel,text,"embed_chunk"));
    await pool.query("INSERT INTO phase2_embedding_cache(model_key,input_hash,dimensions,embedding) VALUES($1,$2,3,$3::vector) ON CONFLICT DO NOTHING",[modelKey,inputHash,JSON.stringify(vector)]);
    for(const config of configs){
      const chunk=randomUUID();
      await pool.query("INSERT INTO phase2_index_state(page_id,document_version,document_hash,config_hash,status) VALUES($1,1,$2,$3,'ready')",[page.id,hash,config]);
      await pool.query(`INSERT INTO phase2_chunks(id,page_id,document_version,document_hash,config_hash,ordinal,content,content_hash,source_locator)
        VALUES($1,$2,1,$3,$4,0,$5,$6,'{}')`,[chunk,page.id,hash,config,text,hashModelInput(text)]);
      await pool.query("INSERT INTO phase2_chunk_embeddings VALUES($1,$2,$3)",[chunk,modelKey,inputHash]);
    }
    return page.id;
  }
  pageIds.cran=await seed("cran","https://cran.r-project.org/web/packages/Alpha/index.html","Alpha package. License: | MIT. Version: | 1.2.3.",[1,0,0]);
  pageIds.rdrr=await seed("rdrr","https://rdrr.io/cran/Alpha/","Alpha documentation. License: | MIT. Version: | 1.2.2.",[1,0,0]);
  await seed("metacran","https://r-pkg.org/pkg/Noise","Unrelated vector-only candidate.",[0,1,0]);
  await seed("rdrr","https://rdrr.io/find/","Alpha License: | MIT. Discovery must be excluded.",[1,0,0]);
  await seed("cran","https://cran.r-project.org/web/packages/Gone/index.html","Alpha License: | MIT. Removed page.",[1,0,0],true);
  await pool.query("UPDATE phase2_index_configs SET active=true");
  launch("src/api.ts");
  await until(async()=>{try{return (await fetch(base+"/health")).ok;}catch{return false;}},"API startup");
  assert.equal((await fetch(base+"/search/hybrid?q=Alpha")).status,401);
  const token=await login(),other=await login(),admin=await login("admin");
  assert.equal((await fetch(base+"/ask",{method:"POST",headers:headers(token),body:'{"question":"x","mode":"graph"}'})).status,400);
  assert.equal((await fetch(base+"/search/hybrid?q=x&site=invalid",{headers:headers(token)})).status,400);
  assert.equal((await fetch(base+"/phase2/requests",{method:"POST",headers:headers(token),body:"{}"})).status,403);
  const replayKey=randomUUID();
  const first=await submit(token,"CROSSSITE Alpha license",{idempotencyKey:replayKey,sites:["cran","rdrr"]});
  const duplicate=await submit(token,"CROSSSITE Alpha license",{idempotencyKey:replayKey,sites:["rdrr","cran"]});assert.equal(first.id,duplicate.id);
  assert.equal((await fetch(base+first.statusUrl,{headers:headers(other)})).status,404);
  assert.equal((await fetch(base+first.statusUrl,{headers:headers(admin)})).status,200);
  assert.deepEqual(calls,{embeddings:0,generation:0,verification:0},"API submission must not call models");
  launch("src/worker.ts");launch("src/worker.ts");
  const good=await done(token,first.id);assert.equal(good.result.refused,false);
  assert.equal(new Set(good.result.citations.map((c:any)=>c.site)).size,2);
  assert.ok(good.result.retrieval.results.every((e:any)=>e.sourceUrl!=="https://rdrr.io/find/" && !e.sourceUrl.includes("Gone")));
  for(const cite of good.result.citations){
    const e=good.result.retrieval.results.find((e:any)=>e.chunkId===cite.chunkId);assert.equal(e.sourceUrl,cite.sourceUrl);
    assert.equal([...e.content].slice(cite.spanStart,cite.spanEnd).join(""),cite.quote);
  }
  const before={...calls};
  await done(token,(await submit(token,"CROSSSITE Alpha license",{sites:["cran","rdrr"]})).id);
  assert.deepEqual(calls,before,"completed model work should be reused on identical inputs");
  const corrected=await done(token,(await submit(token,"BADID Alpha license")).id);
  assert.equal(corrected.result.refused,false);assert.equal(corrected.generationAttempts,2);assert.equal(corrected.validationFailures,1);
  for(const question of ["BADQUOTE Alpha license","UNSUPPORTEDCLAIM Alpha license"]){
    const r=await done(token,(await submit(token,question)).id);assert.equal(r.result.refused,true);
    assert.equal(r.generationAttempts,2);assert.equal(r.result.citations.length,0);assert.equal(r.result.claims.length,0);
  }
  assert.equal((await done(token,(await submit(token,"UNSUPPORTED future price Alpha")).id)).result.refused,true);
  await done(token,(await submit(token,"RETRY Alpha license")).id);assert.equal(retryCalls,2);
  const failed=await submit(token,"FAIL_PROVIDER Alpha license");
  await until(async()=>(await poll(token,failed.id)).status==="failed","terminal model failure");
  assert.equal((await poll(token,failed.id)).result,null);
  failingProvider=false;
  assert.equal((await done(token,(await submit(token,"FAIL_PROVIDER Alpha license")).id)).result.refused,false);
  const search=await fetch(base+`/search/hybrid?q=vectoronly&site=metacran&configHash=${configs[1]}`,{headers:headers(token)});
  assert.equal(search.status,202);
  const searchResult=await done(token,((await search.json()) as {id:string}).id);
  assert.ok(searchResult.result.retrieval.results.length);
  assert.ok(searchResult.result.retrieval.results.every((e:any)=>e.site==="metacran" && e.configHash===configs[1] && e.keywordRank===null && e.vectorRank));
  await pool.query("UPDATE phase2_index_state SET status='pending' WHERE page_id=$1",[pageIds.cran]);
  const waiting=await submit(token,"WAIT Alpha license",{sites:["cran"]});
  await until(async()=>(await poll(token,waiting.id)).status==="indexing_pending","pending index state");
  await pool.query("UPDATE phase2_index_state SET status='ready' WHERE page_id=$1",[pageIds.cran]);
  await done(token,waiting.id);
  const inFlight=await submit(token,"CHANGEDURING Alpha license",{sites:["cran"]});
  await until(async()=>(await poll(token,inFlight.id)).status==="generating","in-flight generation");
  await transaction(async c=>{
    const d:Content={title:"Alpha",blocks:[{type:"p",text:"Alpha package. License: | MIT. Version: | 1.2.4."}],fields:{package:"Alpha"},links:[]};
    const hash=contentHash(d);
    await c.query("INSERT INTO versions(page_id,version,title,blocks,fields,links,hash) VALUES($1,2,$2,$3,$4,'[]',$5)",
      [pageIds.cran,d.title,JSON.stringify(d.blocks),d.fields,hash]);
    await c.query("UPDATE pages SET version=2,hash=$2,search_text=$3,search_vector=to_tsvector('simple',$3) WHERE id=$1",
      [pageIds.cran,hash,searchableText(d)]);
  });
  assert.equal((await poll(token,inFlight.id)).status,"stale");
  assert.equal((await poll(token,inFlight.id)).result,null);
  const changed=await done(token,(await submit(token,"UPDATED Alpha license",{sites:["cran"]})).id);
  assert.ok(changed.result.citations.every((c:any)=>c.documentVersion===2));
  assert.ok(changed.result.retrieval.results.every((e:any)=>e.documentVersion===2));
  // A completed answer must not be served after a source is removed.
  await pool.query("UPDATE pages SET removed=true WHERE id=$1",[pageIds.cran]);
  const stale=await poll(token,first.id);assert.equal(stale.status,"stale");assert.equal(stale.result,null);
  const afterRemoval=await done(token,(await submit(token,"Alpha license after removal",{sites:["rdrr"]})).id);
  assert.ok(afterRemoval.result.retrieval.results.every((e:any)=>e.site==="rdrr"));
  assert.equal(await (async()=> (await pool.query("SELECT count(*)::int AS count FROM phase2_graph_nodes")).rows[0].count)(),0);
  console.log(JSON.stringify({status:"passed",backend:"mock",apiSubmissionModelCalls:0,crossSiteAnswer:true,
    citationsResolve:true,siteAndConfigFilters:true,vectorOnlyFallback:true,listingAndRemovedExcluded:true,
    idempotencyAndOwnerIsolation:true,cacheReuse:true,invalidCitationRegenerated:true,invalidQuotesRefused:true,
    unsupportedClaimsRefused:true,explicitRefusal:true,providerRetry:true,indexingPending:true,
    staleAnswersWithheld:true,changedDuringGenerationWithheld:true,currentVersionOnly:true,
    terminalFailureVisible:true,explicitFailureRetry:true,graphIndependent:true,calls}));
} finally {
  for(const child of children)child.kill("SIGTERM");
  await Promise.all(children.map(child=>new Promise<void>(resolve=>{
    if(child.exitCode!==null)return resolve();
    const timer=setTimeout(()=>{child.kill("SIGKILL");resolve();},5000);
    child.once("exit",()=>{clearTimeout(timer);resolve();});
  })));
  await boss.stop();await pool.end();server.closeAllConnections();server.close();
}
