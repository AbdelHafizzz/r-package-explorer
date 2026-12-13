import { readFile } from "node:fs/promises";
import { transaction } from "./store.ts";
import { enqueueInTransaction } from "./phase2-requests.ts";
import { modelConfiguration } from "./phase2-jobs.ts";
import { createModelProvider, hashModelInput } from "./model-provider.ts";
import { ontologyVersion, validateGraphCandidates, type GraphCandidates } from "./graph-contract.ts";
import { selectorCandidates, exactSpan, normalizeGraphText } from "./graph-selectors.ts";
import { persistGraph, pruneGraph } from "./graph-storage.ts";
import { eligiblePackage } from "./chunking.ts";

export const graphOptions={json:true,temperature:0,seed:42,contextTokens:8192,maxTokens:1800};
// Invoked by an administrative indexing script, never by an API handler.
export async function registerGraphConfig(indexConfigHash:string,pageIds:string[]|null=null) {
  const model=modelConfiguration(), digest=await createModelProvider(model.name).modelDigest(model.generationModel);
  const prompt=await readFile("prompts/graph-extract-v1.txt","utf8");
  const configuration={ontologyVersion,model,digest,prompt,options:graphOptions,selectorVersion:"selectors-v1",resolutionVersion:"resolution-v2"};
  const scope=pageIds?[...new Set(pageIds)].sort():null;
  const hash=hashModelInput({indexConfigHash,configuration,pageIds:scope});
  await transaction(async c=>{
    await c.query("SELECT pg_advisory_xact_lock(611206)");
    await c.query("UPDATE phase2_graph_configs SET active=false WHERE index_config_hash=$1 AND page_ids IS NOT DISTINCT FROM $2::bigint[] AND hash<>$3",[indexConfigHash,scope,hash]);
    await c.query(`INSERT INTO phase2_graph_configs(hash,index_config_hash,configuration,page_ids) VALUES($1,$2,$3,$4)
      ON CONFLICT(hash) DO UPDATE SET active=true`,[hash,indexConfigHash,configuration,scope]);
  });
  return hash;
}
export function modelGraphCandidates(text:string,content:string,packageName:string):GraphCandidates {
  if(text.length>40000)throw new Error("Extraction output too large");
  const raw=JSON.parse(text);
  if(!raw || typeof raw!=="object" || Array.isArray(raw) || Object.keys(raw).join()!=="facts" || !Array.isArray(raw.facts) || raw.facts.length>12)throw new Error("Invalid extraction schema");
  const graph:GraphCandidates={nodes:[],edges:[]};
  for(const [i,f] of raw.facts.entries()) {
    if(!f || typeof f!=="object" || Array.isArray(f) || Object.keys(f).some(k=>!["type","name","quote"].includes(k)) ||
      !["COVERS","PROVIDES_FUNCTION"].includes(f.type) || typeof f.name!=="string" || !f.name.trim() || f.name.length>200 ||
      typeof f.quote!=="string" || f.quote.length>1000 || !f.quote.includes(f.name))throw new Error("Invalid or ungrounded model fact");
    if(f.type==="PROVIDES_FUNCTION" && !/function|\(\)|^[A-Za-z.][\w.]*\s*:/i.test(f.quote))throw new Error("Function requires an explicit description");
    const span=exactSpan(content,f.quote),name=normalizeGraphText(f.name);
    graph.nodes.push({id:`p${i}`,type:"Package",name:packageName,props:{ecosystem:"R",package_name:packageName},...span},
      {id:`t${i}`,type:f.type==="COVERS"?"Topic":"Function",name,
        props:f.type==="COVERS"?{label:name}:{package_key:`R:${packageName}`,symbol:name},...span});
    graph.edges.push({type:f.type,source:`p${i}`,target:`t${i}`,props:{},...span});
  }
  return validateGraphCandidates(JSON.stringify(graph),content);
}
export async function advanceGraphExtraction() {
  // Short graph transitions serialize writes/pruning, but never hold this lock during inference.
  return transaction(async c=>{
    if(!(await c.query("SELECT pg_try_advisory_xact_lock(611206) AS locked")).rows[0].locked)return;
    await pruneGraph(c);
    await c.query(`INSERT INTO phase2_graph_state(chunk_id,config_hash,status)
      SELECT c.id,k.hash,'queued' FROM phase2_current_chunks c JOIN phase2_graph_configs k ON k.index_config_hash=c.config_hash AND k.active
      JOIN phase2_index_configs i ON i.hash=c.config_hash AND i.active
      WHERE (k.page_ids IS NULL OR c.page_id=ANY(k.page_ids)) AND NOT EXISTS
      (SELECT 1 FROM phase2_graph_state s WHERE s.chunk_id=c.id AND s.config_hash=k.hash)
      ORDER BY c.page_id,c.ordinal LIMIT 20 ON CONFLICT DO NOTHING`);
    const states=(await c.query(`SELECT s.*,c.content,c.source_url,c.page_id,c.document_version,v.fields,k.configuration,k.index_config_hash
      FROM phase2_graph_state s JOIN phase2_current_chunks c ON c.id=s.chunk_id
      JOIN versions v ON (v.page_id,v.version)=(c.page_id,c.document_version)
      JOIN phase2_graph_configs k ON k.hash=s.config_hash AND k.active
      WHERE s.status IN ('queued','generating') ORDER BY (s.status='generating') DESC,s.updated_at LIMIT 20 FOR UPDATE OF s`)).rows;
    for(const s of states) {
      const packageName=eligiblePackage(s.source_url);
      if(!packageName)continue;
      if(s.configuration.selectorVersion!=="selectors-v1" || s.configuration.resolutionVersion!=="resolution-v2" || s.configuration.ontologyVersion!==ontologyVersion) {
        await c.query("UPDATE phase2_graph_state SET status='failed',error='Register a graph configuration for the installed extractor version' WHERE chunk_id=$1 AND config_hash=$2",[s.chunk_id,s.config_hash]);continue;
      }
      if(s.status==="queued") {
        if(Number((await c.query("SELECT count(*) FROM phase2_graph_state WHERE status='generating'")).rows[0].count)>=4)continue;
        const child=await enqueueInTransaction(c,"answer",{
          messages:[{role:"system",content:s.configuration.prompt},{role:"user",content:JSON.stringify({package:packageName,selectorFacts:s.fields,chunk:s.content})}],
          _modelConfig:s.configuration.model,_expectedGenerationDigest:s.configuration.digest,_generationOptions:s.configuration.options
        },{task:"graph-extraction",ontologyVersion,indexConfig:s.index_config_hash},true);
        await c.query("UPDATE phase2_graph_state SET status='generating',request_id=$3,updated_at=now() WHERE chunk_id=$1 AND config_hash=$2",[s.chunk_id,s.config_hash,child.id]);
        continue;
      }
      const child=(await c.query("SELECT status,result,error FROM phase2_requests WHERE id=$1",[s.request_id])).rows[0];
      if(child?.status==="failed") {
        await c.query("UPDATE phase2_graph_state SET status='failed',error=$3,updated_at=now() WHERE chunk_id=$1 AND config_hash=$2",[s.chunk_id,s.config_hash,child.error]);continue;
      }
      if(child?.status!=="succeeded")continue;
      // Lock the page only while committing facts, so concurrent crawl updates cannot race this check.
      const current=(await c.query("SELECT version,removed FROM pages WHERE id=$1 FOR SHARE",[s.page_id])).rows[0];
      if(current.removed || current.version!==s.document_version)continue;
      await c.query("SAVEPOINT graph_chunk");
      let selectorsSaved=false;
      try {
        const selected=selectorCandidates(s.content,s.source_url,s.fields);
        await persistGraph(c,s.chunk_id,s.config_hash,selected.graph,"selector",selected.observations,packageName);
        await c.query("SAVEPOINT graph_model");selectorsSaved=true;
        const generated=modelGraphCandidates(child.result.text,s.content,packageName);
        await persistGraph(c,s.chunk_id,s.config_hash,generated,"llm",selected.observations,packageName);
        await c.query("UPDATE phase2_graph_state SET status='ready',error=NULL,updated_at=now() WHERE chunk_id=$1 AND config_hash=$2",[s.chunk_id,s.config_hash]);
      } catch(error) {
        await c.query(selectorsSaved?"ROLLBACK TO SAVEPOINT graph_model":"ROLLBACK TO SAVEPOINT graph_chunk");
        const reason=error instanceof Error?error.message:"Invalid graph extraction";
        await c.query("INSERT INTO phase2_graph_rejections(chunk_id,config_hash,reason,output_hash) VALUES($1,$2,$3,$4)",[s.chunk_id,s.config_hash,reason,hashModelInput(child.result.text)]);
        await c.query("UPDATE phase2_graph_state SET status='rejected',error=$3,updated_at=now() WHERE chunk_id=$1 AND config_hash=$2",[s.chunk_id,s.config_hash,reason]);
      }
      await c.query("RELEASE SAVEPOINT graph_chunk");
    }
  });
}
