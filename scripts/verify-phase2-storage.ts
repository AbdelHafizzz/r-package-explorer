import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { pool } from "../src/store.ts";

const c = await pool.connect();
try {
  await c.query("BEGIN");
  const hash = "a".repeat(64), config = "b".repeat(64), model = "c".repeat(64);
  const page = (await c.query(`INSERT INTO pages(url,site,version,hash) VALUES($1,'storage-check',1,$2) RETURNING id`,
    [`https://example.test/${randomUUID()}`, hash])).rows[0].id;
  await c.query(`INSERT INTO versions(page_id,version,title,blocks,fields,links,hash)
    VALUES($1,1,'Check','[{}]','{}','[]',$2),($1,2,'Check','[{}]','{}','[]',$2)`, [page, hash]);
  await c.query(`INSERT INTO phase2_index_state(page_id,document_version,document_hash,config_hash,status)
    VALUES($1,1,$2,$3,'ready')`, [page, hash, config]);
  const chunk = randomUUID();
  await c.query(`INSERT INTO phase2_chunks(id,page_id,document_version,document_hash,config_hash,ordinal,content,content_hash,source_locator)
    VALUES($1,$2,1,$3::text,$4,0,'alpha depends on beta',$3::text,'{}')`, [chunk, page, hash, config]);
  await c.query(`INSERT INTO phase2_embedding_models VALUES($1,'test','test','test',3,'test')`, [model]);
  await c.query(`INSERT INTO phase2_embedding_cache(model_key,input_hash,dimensions,embedding) VALUES($1,$2,3,'[1,0,0]')`, [model, hash]);
  const nearest = (await c.query(`SELECT embedding <=> '[1,0,0]'::vector AS distance FROM phase2_embedding_cache WHERE model_key=$1`, [model])).rows[0];
  assert.equal(nearest.distance, 0);
  let rejected = 0;
  async function rejects(sql: string, args: unknown[]) {
    await c.query("SAVEPOINT invalid_input");
    await assert.rejects(c.query(sql, args));
    await c.query("ROLLBACK TO SAVEPOINT invalid_input");
    rejected++;
  }
  await rejects(`INSERT INTO phase2_embedding_cache(model_key,input_hash,dimensions,embedding) VALUES($1,$2,3,'[1,0]')`, [model, config]);
  await rejects(`INSERT INTO phase2_chunks(id,page_id,document_version,document_hash,config_hash,ordinal,content,content_hash,source_locator)
    VALUES($1,$2,1,$3::text,$4,1,'bad',$3::text,'{}')`, [randomUUID(), page, config, config]);
  const node = randomUUID(), target = randomUUID(), edge = randomUUID();
  await c.query(`INSERT INTO phase2_graph_nodes(id,type,canonical_key,name,ontology_version)
    VALUES($1,'Package','R:alpha','alpha','1'),($2,'Package','R:beta','beta','1')`, [node, target]);
  await rejects(`INSERT INTO phase2_graph_edges(id,type,source_id,target_id,target_type,ontology_version)
    VALUES($1,'AUTHORED_BY',$2,$3,'Package','1')`, [edge, node, target]);
  await c.query(`INSERT INTO phase2_graph_edges(id,type,source_id,target_id,target_type,props,ontology_version)
    VALUES($1,'DEPENDS_ON',$2,$3,'Package','{"kind":"depends"}','1')`, [edge, node, target]);
  await rejects(`INSERT INTO phase2_graph_evidence(id,edge_id,chunk_id,span_start,span_end,quote,method,config_hash,ontology_version)
    VALUES($1,$2,$3,0,5,'wrong','selector',$4,'1')`, [randomUUID(), edge, chunk, config]);
  await c.query(`INSERT INTO phase2_graph_evidence(id,edge_id,chunk_id,span_start,span_end,quote,method,config_hash,ontology_version)
    VALUES($1,$2,$3,0,5,'alpha','selector',$4,'1')`, [randomUUID(), edge, chunk, config]);
  const count = async (view: string) => Number((await c.query(`SELECT count(*) FROM ${view} WHERE page_id=$1`, [page])).rows[0].count);
  assert.equal(await count("phase2_current_chunks"), 1);
  assert.equal(await count("phase2_current_graph_evidence"), 1);
  await c.query("UPDATE pages SET version=2 WHERE id=$1", [page]);
  assert.equal(await count("phase2_current_chunks"), 0);
  assert.equal(await count("phase2_current_graph_evidence"), 0);
  await c.query("UPDATE pages SET version=1,removed=true WHERE id=$1", [page]);
  assert.equal(await count("phase2_current_chunks"), 0);
  console.log(JSON.stringify({ status: "passed", invalidRowsRejected: rejected,
    vectorDistance: nearest.distance, staleAndRemovedEvidenceHidden: true, rolledBack: true }));
} finally {
  await c.query("ROLLBACK");
  c.release();
  await pool.end();
}
