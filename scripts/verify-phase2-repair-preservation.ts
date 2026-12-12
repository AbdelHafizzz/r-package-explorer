import assert from "node:assert/strict";
import { Pool } from "pg";
import { pool, connection } from "../src/store.ts";
// Restore the pre-Step-4 backup into this separate database before running.
const before=new Pool({...connection,database:"phase2_step4_before"});
const versionsSQL="SELECT page_id,version,md5(to_jsonb(v)::text) AS fingerprint FROM versions v ORDER BY page_id,version";
const pagesSQL="SELECT id,version,hash,md5((to_jsonb(p)-'version'-'hash'-'search_text'-'search_vector')::text) AS metadata FROM pages p ORDER BY id";
const rawSQL="SELECT id,md5(to_jsonb(f)::text) AS fingerprint FROM page_fetches f ORDER BY id";
try {
  const originalVersions=(await before.query(versionsSQL)).rows;
  const currentVersions=(await pool.query(versionsSQL)).rows;
  const lookup=new Map(currentVersions.map(r=>[`${r.page_id}/${r.version}`,r.fingerprint]));
  for(const row of originalVersions)assert.equal(lookup.get(`${row.page_id}/${row.version}`),row.fingerprint);
  const originalPages=(await before.query(pagesSQL)).rows,currentPages=(await pool.query(pagesSQL)).rows;
  assert.equal(originalPages.length,currentPages.length);
  const repaired=new Set((await pool.query("SELECT DISTINCT page_id FROM phase2_repair_audit WHERE outcome='changed'")).rows.map(r=>r.page_id));
  for(let i=0;i<originalPages.length;i++) {
    const old=originalPages[i],now=currentPages[i];assert.equal(old.id,now.id);assert.equal(old.metadata,now.metadata);
    if(!repaired.has(old.id))assert.deepEqual(now,old);
    else { assert.equal(now.version,old.version+1);assert.notEqual(now.hash,old.hash); }
  }
  assert.deepEqual((await pool.query(rawSQL)).rows,(await before.query(rawSQL)).rows);
  console.log(JSON.stringify({status:"passed",historicalVersionsUnchanged:originalVersions.length,
    rawFetchesUnchanged:(await before.query(rawSQL)).rowCount,unchangedPages:originalPages.length-repaired.size,
    repairedPages:repaired.size,newVersions:currentVersions.length-originalVersions.length,pageMetadataPreserved:true}));
} finally { await before.end();await pool.end(); }
