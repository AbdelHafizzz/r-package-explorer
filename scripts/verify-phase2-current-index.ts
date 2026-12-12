import assert from "node:assert/strict";
import { writeFile, mkdir } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { pool, configure, boss } from "../src/store.ts";
import { chunkDocument, eligiblePackage } from "../src/chunking.ts";
import { enqueueModelRequest, getModelRequest } from "../src/phase2-requests.ts";
import { randomUUID } from "node:crypto";
try {
  await configure();
  const configs=(await pool.query("SELECT hash,name,configuration FROM phase2_index_configs WHERE active ORDER BY name")).rows;
  assert.equal(configs.length,2);
  const deadline=Date.now()+20*60_000;
  while(true) {
    const remaining=(await pool.query("SELECT status,count(*)::int AS count FROM phase2_current_index_status WHERE status NOT IN ('ready','excluded') GROUP BY status")).rows;
    if(!remaining.length)break;
    assert.ok(!remaining.some(r=>r.status==='failed'),JSON.stringify(remaining));
    if(Date.now()>deadline)throw new Error("Index completion timeout");
    await delay(1000);
  }
  const documents=(await pool.query(`SELECT p.id,p.url,p.version,p.hash,v.title,v.fields,v.blocks,v.links FROM pages p
    JOIN versions v ON (v.page_id,v.version)=(p.id,p.version) WHERE NOT p.removed ORDER BY p.id`)).rows;
  const results=[];
  for(const config of configs) {
    let chunks=0,eligible=0;
    for(const doc of documents) {
      const actual=(await pool.query("SELECT content,content_hash,heading_path,source_locator FROM phase2_current_chunks WHERE page_id=$1 AND config_hash=$2 ORDER BY ordinal",[doc.id,config.hash])).rows;
      if(!eligiblePackage(doc.url)) { assert.equal(actual.length,0);continue; }
      eligible++;
      const expected=chunkDocument(doc,doc.url,config.configuration.chunking);
      assert.deepEqual(actual,expected.map(c=>({content:c.content,content_hash:c.contentHash,heading_path:c.headingPath,source_locator:c.sourceLocator})));
      chunks+=actual.length;
    }
    results.push({name:config.name,hash:config.hash,eligibleDocuments:eligible,chunks,configuration:config.configuration});
  }
  const usageSQL=`SELECT count(*)::int AS calls,coalesce(sum(input_tokens),0)::bigint AS input_tokens,
    coalesce(sum(cost_usd),0)::float AS api_cost_usd FROM phase2_model_usage u JOIN phase2_requests r ON r.id=u.request_id
    WHERE r.payload ? '_indexConfigHash'`;
  const before=(await pool.query(usageSQL)).rows[0];
  const page=documents.find(d=>eligiblePackage(d.url));
  for(const config of configs) {
    const request=await enqueueModelRequest({kind:"index_page",payload:{pageId:page.id,configHash:config.hash},cacheIdentity:{verification:randomUUID()}});
    const waitDeadline=Date.now()+90_000;
    while(true) {
      const row=await getModelRequest(request.id);
      if(row.status==='succeeded')break;
      assert.notEqual(row.status,'failed');
      if(Date.now()>waitDeadline)throw new Error("Rerun timeout");
      await delay(250);
    }
  }
  const after=(await pool.query(usageSQL)).rows[0];assert.deepEqual(after,before);
  const report={status:"passed",backend:"real_ollama",configurations:results,usage:after,
    fullChunkReproduction:true,unchangedRerunAdditionalModelCalls:0,
    states:(await pool.query("SELECT status,count(*)::int AS count FROM phase2_current_index_status GROUP BY status ORDER BY status")).rows,
    embeddings:(await pool.query(`SELECT count(*)::int AS chunk_links,count(DISTINCT (e.model_key,e.input_hash))::int AS unique_embeddings
      FROM phase2_chunk_embeddings e JOIN phase2_chunks c ON c.id=e.chunk_id WHERE c.config_hash=ANY($1::text[])`,[configs.map(c=>c.hash)])).rows[0],
    attempts:(await pool.query(`SELECT a.status,count(*)::int AS count FROM phase2_model_attempts a JOIN phase2_requests r ON r.id=a.request_id
      WHERE r.payload ? '_indexConfigHash' GROUP BY a.status`)).rows};
  await mkdir("artifacts/step4",{recursive:true});
  await writeFile("artifacts/step4/current-index-verification.json",JSON.stringify(report,null,2)+"\n");
  console.log(JSON.stringify(report));
} finally { await boss.stop();await pool.end(); }
