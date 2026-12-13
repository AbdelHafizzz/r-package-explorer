import assert from "node:assert/strict";
import { Pool } from "pg";
import { pool, connection } from "../src/store.ts";
// Restore artifacts/step5/before.dump into this isolated database first.
const before = new Pool({...connection,database:"phase2_step5_before"});
try {
  const tables=["pages","versions","page_fetches","phase2_index_configs","phase2_index_state","phase2_chunks",
    "phase2_chunk_embeddings","phase2_graph_nodes","phase2_graph_edges","phase2_graph_evidence","phase2_graph_aliases"];
  const preserved=[];
  for(const table of tables){
    const sql=`SELECT count(*)::int AS rows,md5(coalesce(string_agg(fingerprint,'' ORDER BY fingerprint),'')) AS fingerprint
      FROM (SELECT md5(to_jsonb(t)::text) AS fingerprint FROM ${table} t) s`;
    const original=(await before.query(sql)).rows[0],current=(await pool.query(sql)).rows[0];
    assert.deepEqual(current,original,table);preserved.push({table,...current});
  }
  const sql="SELECT model_key,input_hash,md5(to_jsonb(e)::text) AS fingerprint FROM phase2_embedding_cache e";
  const original=(await before.query(sql)).rows,current=(await pool.query(sql)).rows;
  const lookup=new Map(current.map(r=>[r.model_key+r.input_hash,r.fingerprint]));
  for(const r of original)assert.equal(lookup.get(r.model_key+r.input_hash),r.fingerprint);
  console.log(JSON.stringify({status:"passed",preserved,existingEmbeddingsUnchanged:original.length,newQueryCacheRows:current.length-original.length}));
} finally {await before.end();await pool.end();}
