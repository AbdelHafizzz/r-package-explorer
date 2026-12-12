import { configure, pool, boss, transaction } from "../src/store.ts";
import { createModelProvider, hashModelInput } from "../src/model-provider.ts";
import { modelConfiguration } from "../src/phase2-jobs.ts";
import { chunkSettings } from "../src/chunking.ts";

try {
  await configure();
  const provider = createModelProvider();
  const digest = await provider.modelDigest(provider.embeddingModel);
  for (const [name, chunking] of Object.entries(chunkSettings)) {
    const configuration = { chunking, model: modelConfiguration(), embeddingDigest: digest };
    const hash = hashModelInput(configuration);
    await transaction(async c => {
      // Register inactive before corpus preparation; activation follows successful backfill.
      await c.query(`INSERT INTO phase2_index_configs(hash,name,configuration,active) VALUES($1,$2,$3,$4)
        ON CONFLICT(hash) DO UPDATE SET active=excluded.active`, [hash,name,configuration,process.argv.includes("--activate")]);
      if (process.argv.includes("--activate")) {
        const bad = (await c.query(`SELECT 1 FROM pages p WHERE p.site='metacran' AND NOT p.removed
          AND NOT EXISTS(SELECT 1 FROM phase2_repair_audit a WHERE a.page_id=p.id AND a.new_version=p.version
            AND a.new_hash=p.hash AND a.outcome IN ('changed','unchanged')) LIMIT 1`)).rowCount;
        if (bad) throw new Error("Complete corpus preparation before activating indexing");
        await c.query(`INSERT INTO phase2_index_state(page_id,document_version,document_hash,config_hash)
          SELECT id,version,hash,$1 FROM pages WHERE version>0 AND NOT removed ON CONFLICT DO NOTHING`, [hash]);
        await c.query(`INSERT INTO phase2_index_outbox(page_id,document_version,config_hash)
          SELECT p.id,p.version,$1 FROM pages p JOIN phase2_index_state s ON s.page_id=p.id AND s.document_version=p.version
          WHERE s.config_hash=$1 AND s.status IN ('pending','failed') AND NOT p.removed
          ON CONFLICT(page_id,document_version,config_hash) DO UPDATE SET dispatched_at=NULL,event_id=gen_random_uuid()`, [hash]);
      }
    });
    console.log(JSON.stringify({ name,hash,configuration,active: process.argv.includes("--activate") }));
  }
} finally { await boss.stop(); await pool.end(); }
