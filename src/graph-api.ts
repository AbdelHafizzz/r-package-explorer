import type {PoolClient} from "pg";
import {transaction} from "./store.ts";
import {parseRagInput} from "./rag-contract.ts";
import {graphDepth,graphNeighborhood,graphState,type GraphScope} from "./graph-retrieval.ts";
async function scopeFor(c:PoolClient,u:URL):Promise<GraphScope> {
  const input=parseRagInput({question:"scope",sites:u.searchParams.getAll("site").flatMap(s=>s.split(",")),
    configHash:u.searchParams.get("configHash")||undefined},"search");
  const requested=input.configHash||process.env.RAG_INDEX_CONFIG||null;
  const config=(await c.query(`SELECT hash FROM phase2_index_configs WHERE active
    AND ($1::text IS NULL AND name='compact' OR hash=$1) ORDER BY created_at DESC,hash LIMIT 1`,[requested])).rows[0];
  if(!config)throw new Error("Invalid or unavailable index configuration");
  return {configHash:config.hash,sites:input.sites};
}
export async function readGraph(u:URL,nodeId?:string,statusOnly=false) {
  return transaction(async c=>{
    await c.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
    await c.query("SET LOCAL statement_timeout='5s'");
    const scope=await scopeFor(c,u),coverage=await graphState(c,scope);
    if(statusOnly)return {configHash:scope.configHash,coverage};
    if(nodeId) {
      if(!/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(nodeId))throw new Error("Invalid node ID");
      const depth=graphDepth(u.searchParams.has("depth")?u.searchParams.get("depth"):undefined);
      const graph=await graphNeighborhood(c,[nodeId],scope,depth);
      return graph.seeds.length?{...graph,configHash:scope.configHash,coverage}:null;
    }
    const query=u.searchParams.get("q")?.trim()||"",limit=Number(u.searchParams.get("limit")||20);
    if(query.length>200||!Number.isInteger(limit)||limit<1||limit>30)throw new Error("Invalid graph search: query <=200 characters, limit 1-30");
    const nodes=(await c.query(`WITH evidence AS (SELECT e.* FROM phase2_current_graph_evidence e JOIN phase2_current_chunks c ON c.id=e.chunk_id
      WHERE c.config_hash=$1 AND e.site=ANY($2::text[]))
      SELECT n.id,n.type,n.name,n.canonical_key AS "canonicalKey" FROM phase2_graph_nodes n
      WHERE EXISTS(SELECT 1 FROM evidence e WHERE e.node_id=n.id)
      AND (strpos(lower(n.name),lower($3))>0 OR strpos(lower(n.canonical_key),lower($3))>0 OR EXISTS
        (SELECT 1 FROM phase2_graph_aliases a JOIN evidence e ON e.id=a.evidence_id WHERE a.node_id=n.id AND strpos(lower(a.alias),lower($3))>0))
      ORDER BY (lower(n.name)=lower($3)) DESC,(n.type='Package') DESC,n.name,n.id LIMIT $4`,[scope.configHash,scope.sites,query,limit])).rows;
    return {nodes,configHash:scope.configHash,coverage};
  });
}
