import { createHash, randomUUID } from "node:crypto";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { pool, transaction } from "../src/store.ts";
import { extract, contentHash, type Content } from "../src/document.ts";
import { eligiblePackage } from "../src/chunking.ts";

import { validateRepair, applyRepair } from "../src/corpus-preparation.ts";

const apply = process.argv.includes("--apply");
const arg = (name: string) => process.argv[process.argv.indexOf(name) + 1];
const sha = (input: string | Buffer) => createHash("sha256").update(input).digest("hex");
try {
  const extractorHash = sha(await readFile("scripts/extract.py"));
  if (apply) {
    if (!process.argv.includes("--backup") || !process.argv.includes("--dry-report")) throw new Error("Apply requires --backup and --dry-report");
    const backup = await readFile(arg("--backup"));
    if (backup.subarray(0,5).toString() !== "PGDMP") throw new Error("Expected a pg_dump custom-format backup");
    const dry = JSON.parse(await readFile(arg("--dry-report"), "utf8"));
    if (dry.mode !== "dry-run" || dry.extractorHash !== extractorHash || dry.counts.quarantined) throw new Error("Dry run must pass with this extractor before applying");
  }
  const invariant = async () => (await pool.query(`SELECT
    (SELECT md5(string_agg(id::text||':'||md5(coalesce(raw_html,''))||':'||md5(coalesce(rendered_html,'')),',' ORDER BY id)) FROM page_fetches) AS raw,
    (SELECT md5(string_agg(jsonb_build_array(id,url,site,latest_fetch,etag,modified,checked,removed)::text,',' ORDER BY id)) FROM pages) AS page_metadata,
    (SELECT count(*)::int FROM versions) AS versions`)).rows[0];
  const before = await invariant();
  const rows = (await pool.query(`SELECT p.id,p.url,p.version,p.hash,v.raw_id,f.raw_html
    FROM pages p JOIN versions v ON (v.page_id,v.version)=(p.id,p.version)
    JOIN page_fetches f ON f.id=v.raw_id WHERE p.site='metacran' AND NOT p.removed ORDER BY p.id`)).rows.filter(r => eligiblePackage(r.url));
  const runId = randomUUID();
  const outcomes: Record<string, unknown>[] = [];
  for (const row of rows) {
    let doc: Content | undefined, hash = row.hash, outcome = "unchanged", detail: string | null = null;
    try {
      doc = await extract(row.raw_html, row.url); validateRepair(doc, row.url);
      hash = contentHash(doc); outcome = hash === row.hash ? "unchanged" : "changed";
    } catch (error) { outcome = "quarantined"; detail = String(error); }
    if (apply) {
      const result = await transaction(c => applyRepair(c,row,doc,runId,extractorHash,detail));
      outcome = result.outcome; detail = result.detail; hash = result.hash;
    }
    outcomes.push({ pageId: row.id, url: row.url, rawId: row.raw_id, oldVersion: row.version,
      newVersion: row.version+(outcome === "changed" ? 1 : 0), oldHash: row.hash,newHash: hash,outcome,detail });
  }
  const counts = Object.fromEntries(["changed","unchanged","quarantined","conflict"].map(s => [s,outcomes.filter(o => o.outcome === s).length]));
  const after = await invariant();
  if (before.raw !== after.raw || before.page_metadata !== after.page_metadata ||
    after.versions !== before.versions+(apply ? counts.changed : 0)) throw new Error("Preparation invariant failed");
  const report = { mode: apply ? "apply" : "dry-run", runId, extractorHash, counts, before, after, outcomes };
  await mkdir("artifacts/step4", { recursive: true });
  const output = process.argv.includes("--output") ? arg("--output") : `artifacts/step4/backfill-${apply ? "apply" : "dry"}.json`;
  await writeFile(output, JSON.stringify(report,null,2)+"\n");
  console.log(JSON.stringify({ output, counts, before, after }));
  if (counts.quarantined || counts.conflict) process.exitCode = 1;
} finally { await pool.end(); }
