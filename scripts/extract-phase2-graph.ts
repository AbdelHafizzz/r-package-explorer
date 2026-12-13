import { pool } from "../src/store.ts";
import { registerGraphConfig } from "../src/graph-extraction.ts";
try {
  const config=(await pool.query(`SELECT hash FROM phase2_index_configs WHERE active AND name='compact' ORDER BY created_at DESC LIMIT 1`)).rows[0]?.hash;
  if(!config)throw new Error("Index compact configuration first");
  const packages=process.argv.slice(2);
  const pages=packages.length?(await pool.query(`SELECT p.id FROM pages p JOIN versions v ON (v.page_id,v.version)=(p.id,p.version)
    WHERE NOT p.removed AND v.fields->>'package'=ANY($1::text[]) ORDER BY p.id`,[packages])).rows.map(r=>r.id):null;
  if(pages && !pages.length)throw new Error("No matching package pages");
  const hash=await registerGraphConfig(config,pages);
  console.log(JSON.stringify({configHash:hash,indexConfig:config,pageIds:pages,packages,scope:pages?"selected packages":"all indexed pages"}));
} finally {await pool.end();}
