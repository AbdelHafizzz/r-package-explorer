import { pool } from "../src/store.ts";
try {
  const states=(await pool.query("SELECT config_hash,status,count(*)::int FROM phase2_graph_state GROUP BY config_hash,status ORDER BY config_hash,status")).rows;
  const counts=(await pool.query(`SELECT (SELECT count(*)::int FROM phase2_current_graph_nodes) AS nodes,
    (SELECT count(*)::int FROM phase2_current_graph_edges) AS edges,(SELECT count(*)::int FROM phase2_current_graph_evidence) AS evidence,
    (SELECT count(*)::int FROM phase2_graph_merges) AS merges`)).rows[0];
  const pending=(await pool.query(`SELECT k.hash,count(*)::int AS unsubmitted FROM phase2_current_chunks c JOIN phase2_graph_configs k
    ON k.index_config_hash=c.config_hash AND k.active WHERE (k.page_ids IS NULL OR c.page_id=ANY(k.page_ids))
    AND NOT EXISTS(SELECT 1 FROM phase2_graph_state s WHERE s.chunk_id=c.id AND s.config_hash=k.hash) GROUP BY k.hash`)).rows;
  const rejections=(await pool.query("SELECT reason,count(*)::int FROM phase2_graph_rejections GROUP BY reason")).rows;
  console.log(JSON.stringify({states,counts,pending,rejections},null,2));
} finally {await pool.end();}
