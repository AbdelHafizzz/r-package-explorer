import assert from "node:assert/strict";
import {mkdir,writeFile} from "node:fs/promises";
import {pool} from "../src/store.ts";
try {
  const configs=(await pool.query("SELECT * FROM phase2_graph_configs WHERE active ORDER BY created_at")).rows;
  const states=(await pool.query(`SELECT s.config_hash,s.status,count(*)::int FROM phase2_graph_state s JOIN phase2_graph_configs k ON k.hash=s.config_hash AND k.active GROUP BY s.config_hash,s.status`)).rows;
  const counts=(await pool.query(`SELECT (SELECT count(*)::int FROM phase2_current_graph_nodes) AS nodes,
    (SELECT count(*)::int FROM phase2_current_graph_edges) AS edges,(SELECT count(*)::int FROM phase2_current_graph_evidence) AS evidence,
    (SELECT count(*)::int FROM phase2_current_graph_aliases) AS aliases`)).rows[0];
  const edges=(await pool.query(`SELECT g.type,s.canonical_key AS source,t.canonical_key AS target,g.props,
    json_agg(json_build_object('url',e.source_url,'version',e.document_version,'quote',e.quote,'method',e.method,'chunkId',e.chunk_id)) AS evidence
    FROM phase2_current_graph_edges g JOIN phase2_current_graph_nodes s ON s.id=g.source_id JOIN phase2_current_graph_nodes t ON t.id=g.target_id
    JOIN phase2_current_graph_evidence e ON e.edge_id=g.id GROUP BY g.id,g.type,s.canonical_key,t.canonical_key,g.props ORDER BY g.type,source,target`)).rows;
  const errors=(await pool.query(`SELECT count(*)::int AS count FROM phase2_current_graph_evidence e JOIN phase2_chunks c ON c.id=e.chunk_id
    WHERE substring(c.content FROM e.span_start+1 FOR e.span_end-e.span_start)<>e.quote`)).rows[0].count;
  assert.equal(errors,0);
  const merges=(await pool.query(`SELECT DISTINCT ON(m.node_type,m.canonical_key) m.* FROM phase2_graph_merges m
    JOIN phase2_current_graph_nodes n ON n.id=m.node_id WHERE m.old_mention->>'source_url'<>m.new_mention->>'source_url'
    ORDER BY m.node_type,m.canonical_key,m.id`)).rows;
  const usage=(await pool.query(`SELECT operation,count(*)::int AS calls,sum(input_tokens) AS input_tokens,sum(output_tokens) AS output_tokens,sum(cost_usd) AS api_cost_usd
    FROM phase2_model_usage WHERE request_id IN (SELECT DISTINCT request_id FROM phase2_graph_state) GROUP BY operation`)).rows;
  const rejections=(await pool.query(`SELECT r.reason,count(*)::int FROM phase2_graph_rejections r JOIN phase2_graph_configs k ON k.hash=r.config_hash AND k.active GROUP BY r.reason`)).rows;
  const report={generatedAt:new Date().toISOString(),configs,states,counts,exactEvidenceSpans:true,edges,mergeCandidates:merges,usage,rejections};
  await mkdir("artifacts/step6",{recursive:true});await writeFile("artifacts/step6/graph-live.json",JSON.stringify(report,null,2)+"\n");
  console.log(JSON.stringify({states,counts,merges:merges.length,usage,rejections}));
} finally {await pool.end();}
