import assert from "node:assert/strict";
import {Pool} from "pg";
import {pool,connection} from "../src/store.ts";
const before=new Pool({...connection,database:"phase2_step6_before"});
try {
  const results=[];
  for(const table of ["pages","versions","page_fetches","phase2_index_configs","phase2_index_state","phase2_chunks","phase2_chunk_embeddings","phase2_embedding_cache"]) {
    const sql=`SELECT count(*)::int AS rows,md5(coalesce(string_agg(fingerprint,'' ORDER BY fingerprint),'')) AS fingerprint
      FROM (SELECT md5(to_jsonb(t)::text) AS fingerprint FROM ${table} t) s`;
    const old=(await before.query(sql)).rows[0],current=(await pool.query(sql)).rows[0];assert.deepEqual(current,old,table);
    results.push({table,...current});
  }
  console.log(JSON.stringify({status:"passed",preserved:results}));
} finally {await before.end();await pool.end();}
