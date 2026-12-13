import type {PoolClient} from "pg";
import type {Evidence} from "./rag-contract.ts";
export type GraphScope={configHash:string;sites:string[]};
export type GraphProof={id:string;chunkId:string;sourceUrl:string;site:string;documentVersion:number;quote:string;spanStart:number;spanEnd:number};
export type GraphNode={id:string;type:string;name:string;canonicalKey:string};
export type GraphEdge={id:string;type:string;source:string;target:string;props:Record<string,string>;depth:number;evidence:GraphProof[]};
export type Subgraph={nodes:GraphNode[];edges:GraphEdge[];seeds:string[];depth:number;truncated:boolean;direction:string;coverage?:unknown};
export function graphDepth(value:unknown) {
  const depth=value===undefined?2:Number(value);
  if(!Number.isInteger(depth)||depth<1||depth>6)throw new Error("Invalid depth: use 1-6");
  return depth;
}
export function questionRelations(question:string) {
  const types=["DEPENDS_ON"];
  if(/suggest|optional/i.test(question))types.push("SUGGESTS");
  if(/function|provides?\b/i.test(question))types.push("PROVIDES_FUNCTION");
  if(/license/i.test(question))types.push("LICENSED_UNDER");
  if(/version|release/i.test(question))types.push("HAS_RELEASE");
  if(/author|wrote|written/i.test(question))types.push("AUTHORED_BY");
  if(/maintain|creator/i.test(question))types.push("MAINTAINED_BY");
  if(/topic|purpose|about|cover/i.test(question))types.push("COVERS");
  if(types.length===1&&!/depend|import|require/i.test(question))types.push("HAS_RELEASE","LICENSED_UNDER","AUTHORED_BY","MAINTAINED_BY","COVERS","PROVIDES_FUNCTION");
  return types;
}
const scopedEvidence=`SELECT e.* FROM phase2_current_graph_evidence e JOIN phase2_current_chunks c ON c.id=e.chunk_id
 WHERE c.config_hash=$1 AND e.site=ANY($2::text[])`;
export async function graphState(c:PoolClient,scope:GraphScope) {
  const coverage=(await c.query(`SELECT count(*)::int AS chunks,
    count(*) FILTER(WHERE s.status IS NULL OR s.status IN ('queued','generating'))::int AS pending,
    count(*) FILTER(WHERE s.status IN ('rejected','failed'))::int AS incomplete
    FROM phase2_current_chunks c JOIN phase2_graph_configs k ON k.index_config_hash=c.config_hash AND k.active
    LEFT JOIN phase2_graph_state s ON s.chunk_id=c.id AND s.config_hash=k.hash
    WHERE c.config_hash=$1 AND c.site=ANY($2::text[]) AND (k.page_ids IS NULL OR c.page_id=ANY(k.page_ids))`,[scope.configHash,scope.sites])).rows[0];
  const signature=(await c.query(`WITH e AS (${scopedEvidence}) SELECT md5(
    coalesce((SELECT string_agg(id::text,',' ORDER BY id) FROM e),'') || ':' ||
    coalesce((SELECT string_agg(hash::text,',' ORDER BY hash) FROM phase2_graph_configs WHERE active AND index_config_hash=$1),'')
    || ':' || $3) AS signature`,[scope.configHash,scope.sites,JSON.stringify(coverage)])).rows[0].signature;
  const registered=(await c.query("SELECT count(*)::int AS count FROM phase2_graph_configs WHERE active AND index_config_hash=$1",[scope.configHash])).rows[0].count;
  const eligible=(await c.query("SELECT count(*)::int AS count FROM phase2_current_chunks WHERE config_hash=$1 AND site=ANY($2::text[])",[scope.configHash,scope.sites])).rows[0].count;
  return {...coverage,signature,available:registered>0,scopeLimited:coverage.chunks<eligible};
}
export async function resolveGraphEntities(c:PoolClient,question:string,scope:GraphScope) {
  const rows=(await c.query(`WITH e AS (${scopedEvidence}), names AS (
    SELECT n.id,n.type,n.name,n.canonical_key,n.name AS alias FROM phase2_graph_nodes n WHERE EXISTS(SELECT 1 FROM e WHERE node_id=n.id)
    UNION SELECT n.id,n.type,n.name,n.canonical_key,a.alias FROM phase2_graph_nodes n JOIN phase2_graph_aliases a ON a.node_id=n.id
      JOIN e ON e.id=a.evidence_id)
    SELECT * FROM names WHERE strpos(lower($3),lower(alias))>0 ORDER BY length(alias) DESC,id LIMIT 100`,[scope.configHash,scope.sites,question])).rows;
  const ids:string[]=[];
  for(const row of rows) {
    const escaped=row.alias.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
    if(new RegExp(`(?<![\\w.])${escaped}(?![\\w.])`,row.type==="Package"?"":"i").test(question)&&!ids.includes(row.id))ids.push(row.id);
    if(ids.length===5)break;
  }
  return ids;
}
export async function graphNeighborhood(c:PoolClient,seeds:string[],scope:GraphScope,depth=2,types:string[]|null=null,direction:"outgoing"|"both"="both"):Promise<Subgraph> {
  depth=graphDepth(depth);
  if(!seeds.length)return {nodes:[],edges:[],seeds:[],depth,truncated:false,direction};
  // One frontier row per depth, capped incident edges and a visited set avoid exponential path enumeration.
  const walk=(await c.query(`WITH RECURSIVE evidence AS MATERIALIZED (${scopedEvidence}),
    candidates AS MATERIALIZED (SELECT g.* FROM phase2_graph_edges g WHERE ($5::text[] IS NULL OR g.type=ANY($5))
      AND EXISTS(SELECT 1 FROM evidence e WHERE e.edge_id=g.id) ORDER BY g.id LIMIT 2001),
    bounded AS (SELECT * FROM candidates ORDER BY id LIMIT 2000),
    walk(level,frontier,visited,edge_ids,limited) AS (
      SELECT 0,$3::uuid[],$3::uuid[],ARRAY[]::uuid[],false
      UNION ALL
      SELECT w.level+1,x.next_nodes,w.visited||x.next_nodes,x.edge_ids,x.limited FROM walk w
      CROSS JOIN LATERAL (
        SELECT coalesce(array_agg(DISTINCT n) FILTER(WHERE NOT n=ANY(w.visited)),ARRAY[]::uuid[]) AS next_nodes,
          coalesce(array_agg(DISTINCT id),ARRAY[]::uuid[]) AS edge_ids,coalesce(bool_or(total>40),false) AS limited
        FROM (SELECT g.id,CASE WHEN g.source_id=ANY(w.frontier) THEN g.target_id ELSE g.source_id END AS n,
          count(*) OVER() AS total FROM bounded g
          WHERE (g.source_id=ANY(w.frontier) OR ($6='both' AND g.target_id=ANY(w.frontier)))
          ORDER BY g.id LIMIT 40) incident
      ) x WHERE w.level<$4 AND cardinality(w.frontier)>0
    ) SELECT level,edge_ids,limited,(SELECT count(*)>2000 FROM candidates) AS candidate_limited FROM walk`,
    [scope.configHash,scope.sites,seeds,depth,types,direction])).rows;
  const depths=new Map<string,number>();
  for(const row of walk)for(const id of row.edge_ids)if(!depths.has(id))depths.set(id,row.level);
  const edges=(await c.query(`WITH all_e AS (${scopedEvidence}), e AS (SELECT * FROM (
    SELECT all_e.*,row_number() OVER(PARTITION BY edge_id ORDER BY id) AS rn FROM all_e) ranked WHERE rn<=3)
    SELECT g.id,g.type,g.source_id AS source,g.target_id AS target,g.props,
    json_agg(json_build_object('id',e.id,'chunkId',e.chunk_id,'sourceUrl',e.source_url,'site',e.site,
    'documentVersion',e.document_version,'quote',e.quote,'spanStart',e.span_start,'spanEnd',e.span_end) ORDER BY e.id) AS evidence
    FROM phase2_graph_edges g JOIN e ON e.edge_id=g.id WHERE g.id=ANY($3::uuid[])
    GROUP BY g.id ORDER BY g.id`,[scope.configHash,scope.sites,[...depths.keys()]])).rows.map(r=>({...r,depth:depths.get(r.id)})) as GraphEdge[];
  const ids=[...new Set([...seeds,...edges.flatMap(e=>[e.source,e.target])])];
  const nodes=(await c.query(`WITH e AS (${scopedEvidence}) SELECT id,type,name,canonical_key AS "canonicalKey" FROM phase2_graph_nodes n
    WHERE id=ANY($3::uuid[]) AND EXISTS(SELECT 1 FROM e WHERE node_id=n.id) ORDER BY id`,[scope.configHash,scope.sites,ids])).rows as GraphNode[];
  return {nodes,edges,seeds:seeds.filter(id=>nodes.some(n=>n.id===id)),depth,direction,truncated:walk.some(r=>r.limited||r.candidate_limited)};
}
export async function graphEvidence(c:PoolClient,question:string,scope:GraphScope,hybrid:Evidence[],limit:number,depth:number) {
  const seeds=await resolveGraphEntities(c,question,scope);
  const direction=/which packages.*(depend|import|author|maintain)|packages (by|using)/i.test(question)?"both":"outgoing";
  const graph=await graphNeighborhood(c,seeds,scope,depth,questionRelations(question),direction);
  const chunkIds=[...new Set([...graph.edges].sort((a,b)=>Number(a.type==='DEPENDS_ON')-Number(b.type==='DEPENDS_ON')||b.depth-a.depth||a.id.localeCompare(b.id)).flatMap(e=>e.evidence.map(p=>p.chunkId)))];
  const rows=(await c.query(`SELECT c.*,v.title FROM phase2_current_chunks c JOIN versions v ON (v.page_id,v.version)=(c.page_id,c.document_version)
    WHERE c.id=ANY($1::uuid[]) AND c.config_hash=$2 AND c.site=ANY($3::text[])`,[chunkIds,scope.configHash,scope.sites])).rows;
  const graphChunks:Evidence[]=chunkIds.flatMap(id=>{
    const r=rows.find(row=>row.id===id);if(!r)return [];
    return [{evidenceId:"",chunkId:r.id,pageId:r.page_id,documentVersion:r.document_version,documentHash:r.document_hash,
      contentHash:r.content_hash,configHash:r.config_hash,sourceUrl:r.source_url,site:r.site,title:r.title,headingPath:r.heading_path,
      sourceLocator:r.source_locator,content:r.content,score:0,keywordRank:null,vectorRank:null,keywordScore:null,vectorSimilarity:null}];
  });
  const evidence:Evidence[]=[];let chars=0;
  const ordered=[...graphChunks.slice(0,Math.max(2,limit-2)),...hybrid,...graphChunks];
  for(const row of ordered) {
    if(evidence.some(e=>e.chunkId===row.chunkId)||chars+row.content.length>16000)continue;
    evidence.push({...row,evidenceId:`E${evidence.length+1}`});chars+=row.content.length;if(evidence.length===limit)break;
  }
  const edges=graph.edges.map(e=>({...e,evidence:e.evidence.filter(p=>evidence.some(r=>r.chunkId===p.chunkId))})).filter(e=>e.evidence.length);
  const kept=new Set(edges.flatMap(e=>[e.source,e.target]));
  return {evidence,subgraph:{...graph,nodes:graph.nodes.filter(n=>kept.has(n.id)||seeds.includes(n.id)),edges,
    truncated:graph.truncated||edges.length<graph.edges.length,coverage:await graphState(c,scope)}};
}
