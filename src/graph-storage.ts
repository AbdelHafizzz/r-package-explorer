import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { hashModelInput } from "./model-provider.ts";
import { ontologyVersion, type GraphCandidateNode, type GraphCandidates } from "./graph-contract.ts";
import { normalizeGraphText, personLabel } from "./graph-selectors.ts";

export function graphIdentity(node:GraphCandidateNode,packageName:string,role:string) {
  const p=node.props, label=normalizeGraphText(node.name);
  switch(node.type) {
    case "Package":return {key:`R:${p.package_name}`,rule:"exact_package"};
    case "Release":return {key:`${p.package_key}@${p.version.trim()}`,rule:"exact_release"};
    case "Function":return {key:`${p.package_key}::${p.symbol.trim()}`,rule:"exact_function"};
    case "License":return {key:normalizeGraphText(p.expression).replaceAll("≥",">="),rule:"full_license_expression"};
    case "Topic": {
      const topic=normalizeGraphText(p.label).toLowerCase();
      if (/^(abc|approximate bayesian computation \(abc\))$/.test(topic) && /approximate bayesian computation/i.test(node.quote)) {
        return {key:"approximate bayesian computation",rule:"explicit_abc_expansion"};
      }
      return {key:topic,rule:"exact_topic_phrase"};
    }
    case "Person": {
      const name=personLabel(label).toLowerCase();
      if(p.orcid)return {key:`orcid:${p.orcid}`,rule:"verified_orcid_checksum"};
      if(p.email){const [local,domain]=p.email.split("@");return {key:`email:${local}@${domain.toLowerCase()}:${name}`,rule:"email_and_exact_full_name"};}
      return {key:`provisional:${packageName}:${role}:${name}`,rule:"package_role_full_name"};
    }
  }
}
export async function pruneGraph(c:PoolClient) {
  // Callers hold the graph writer lock. Current views already hide obsolete evidence.
  await c.query(`DELETE FROM phase2_graph_state s WHERE NOT EXISTS
    (SELECT 1 FROM phase2_current_chunks c JOIN phase2_graph_configs k ON k.hash=s.config_hash AND k.active
      JOIN phase2_index_configs i ON i.hash=c.config_hash AND i.active WHERE c.id=s.chunk_id)`);
  await c.query(`DELETE FROM phase2_graph_evidence e WHERE NOT EXISTS
    (SELECT 1 FROM phase2_current_graph_evidence current WHERE current.id=e.id)`);
  await c.query(`DELETE FROM phase2_graph_edges g WHERE NOT EXISTS(SELECT 1 FROM phase2_graph_evidence e WHERE e.edge_id=g.id)`);
  await c.query(`DELETE FROM phase2_graph_nodes n WHERE NOT EXISTS(SELECT 1 FROM phase2_graph_evidence e WHERE e.node_id=n.id)
    AND NOT EXISTS(SELECT 1 FROM phase2_graph_edges g WHERE g.source_id=n.id OR g.target_id=n.id)`);
}
export async function persistGraph(c:PoolClient,chunkId:string,configHash:string,graph:GraphCandidates,
  method:"selector"|"llm",observations:Record<string,unknown>,packageName:string) {
  const resolved=new Map<string,string>();
  async function evidence(nodeId:string|null,edgeId:string|null,span:{quote:string;spanStart:number;spanEnd:number}) {
    return (await c.query(`INSERT INTO phase2_graph_evidence(id,node_id,edge_id,chunk_id,span_start,span_end,quote,method,config_hash,ontology_version,observations)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
      ON CONFLICT(node_id,edge_id,chunk_id,span_start,span_end,config_hash) DO UPDATE SET observations=excluded.observations RETURNING id`,
      [randomUUID(),nodeId,edgeId,chunkId,span.spanStart,span.spanEnd,span.quote,method,configHash,ontologyVersion,observations])).rows[0].id;
  }
  for(const node of graph.nodes) {
    const roles=graph.edges.filter(e=>e.target===node.id).map(e=>e.type).sort().join("+");
    let {key,rule}=graphIdentity(node,packageName,roles);
    const old=(await c.query("SELECT * FROM phase2_graph_nodes WHERE ontology_version=$1 AND type=$2 AND canonical_key=$3",
      [ontologyVersion,node.type,key])).rows[0];
    // Conflicting identifiers/names never force a merge. Keep the conflicting mention isolated and auditable.
    if(old && node.type==="Person" && (personLabel(old.name).toLowerCase()!==personLabel(node.name).toLowerCase() ||
      (old.props.orcid && node.props.orcid && old.props.orcid!==node.props.orcid))) {
      key+=`:conflict:${hashModelInput({name:node.name,props:node.props})}`;rule="identifier_conflict_isolated";
    }
    const saved=(await c.query(`INSERT INTO phase2_graph_nodes(id,type,canonical_key,name,props,ontology_version) VALUES($1,$2,$3,$4,$5,$6)
      ON CONFLICT(ontology_version,type,canonical_key) DO UPDATE SET canonical_key=excluded.canonical_key RETURNING id`,
      [randomUUID(),node.type,key,normalizeGraphText(node.name),node.props,ontologyVersion])).rows[0].id;
    const previous=(await c.query(`SELECT e.chunk_id,e.quote,c.source_url,c.document_version,n.name,n.props
      FROM phase2_current_graph_evidence e JOIN phase2_graph_nodes n ON n.id=e.node_id
      JOIN phase2_current_chunks c ON c.id=e.chunk_id WHERE e.node_id=$1 AND e.chunk_id<>$2 ORDER BY e.id LIMIT 1`,[saved,chunkId])).rows[0];
    const incoming=(await c.query("SELECT source_url,document_version FROM phase2_current_chunks WHERE id=$1",[chunkId])).rows[0];
    if(previous)await c.query(`INSERT INTO phase2_graph_merges(node_id,canonical_key,node_type,old_mention,new_mention,rule)
      VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,[saved,key,node.type,previous,
      {chunk_id:chunkId,quote:node.quote,name:node.name,props:node.props,...incoming},rule]);
    const evidenceId=await evidence(saved,null,node);
    await c.query("INSERT INTO phase2_graph_aliases(node_id,alias,evidence_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",[saved,node.name,evidenceId]);
    if(node.type==="Person") {
      const original=normalizeGraphText(node.quote.replace(/<[^>]*>/g,"").replace(/\[[^\]]*\]/g,"").replace(/\([^)]*\)/g,""));
      if(personLabel(original)===personLabel(node.name))await c.query("INSERT INTO phase2_graph_aliases(node_id,alias,evidence_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",[saved,original,evidenceId]);
    }
    resolved.set(node.id,saved);
  }
  for(const edge of graph.edges) {
    const target=graph.nodes.find(n=>n.id===edge.target)!;
    const saved=(await c.query(`INSERT INTO phase2_graph_edges(id,type,source_id,target_id,target_type,props,ontology_version)
      VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(ontology_version,type,source_id,target_id,props)
      DO UPDATE SET type=excluded.type RETURNING id`,[randomUUID(),edge.type,resolved.get(edge.source),resolved.get(edge.target),target.type,edge.props,ontologyVersion])).rows[0].id;
    await evidence(null,saved,edge);
  }
}
