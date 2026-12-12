// Run against an isolated restored database, with no competing model consumers.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { readFile } from "node:fs/promises";
import { boss, configure, pool } from "../src/store.ts";
import { enqueueModelRequest, getModelRequest } from "../src/phase2-requests.ts";
import { hashModelInput } from "../src/model-provider.ts";

if (process.env.POSTGRES_HOST !== "wholesale-step3-db-check") throw new Error("This verification requires the isolated Step 3 database");
const run = randomUUID();
const configHash = hashModelInput({ run });
const ids: string[] = [];
const chunkId = randomUUID();
const worker = spawn(process.execPath, ["--experimental-strip-types", "src/worker.ts"], { env: process.env, stdio: ["ignore", "pipe", "pipe"] });
let workerLog = "";
worker.stdout.on("data", b => { workerLog += b; });
worker.stderr.on("data", b => { workerLog += b; });
async function submit(kind: "index_page" | "embed_query" | "embed_chunk" | "answer" | "extract_chunk", payload: Record<string, unknown>, identity = randomUUID()) {
  const request = await enqueueModelRequest({ kind, payload, cacheIdentity: { run, identity } });
  ids.push(request.id);
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    const row = await getModelRequest(request.id);
    if (row.status === "failed") throw new Error(row.error);
    if (row.status === "succeeded") return row;
    await delay(500);
  }
  throw new Error(`Request timeout: ${workerLog}`);
}
try {
  await configure();
  const questions = JSON.parse(await readFile("eval/questions.json", "utf8"));
  const evidence = questions.questions[0].evidence[0];
  const prepared = await submit("index_page", { pageId: evidence.document_id, configHash });
  assert.equal(prepared.result.stage, "prepared_for_chunking");
  await pool.query(`INSERT INTO phase2_chunks(id,page_id,document_version,document_hash,config_hash,ordinal,content,content_hash,source_locator)
    VALUES($1,$2,$3,$4,$5,0,$6,$7,$8)`, [chunkId, evidence.document_id, evidence.document_version,
    evidence.content_hash, configHash, evidence.quote, hashModelInput(evidence.quote), JSON.stringify({ locator: evidence.locator })]);
  const embedded = await submit("embed_chunk", { chunkId, text: evidence.quote });
  assert.equal(embedded.result.vector.length, 768);
  const reuse = await submit("embed_chunk", { chunkId, text: evidence.quote });
  assert.equal(reuse.cache_hits, 1);
  assert.deepEqual(reuse.result.vector, embedded.result.vector);
  const query = await submit("embed_query", { text: evidence.quote });
  assert.equal(query.result.vector.length, 768);
  assert.notEqual(query.result.inputHash, embedded.result.inputHash);
  await pool.query(`UPDATE phase2_index_state SET status='ready' WHERE config_hash=$1`, [configHash]);
  const extracted = await submit("extract_chunk", { chunkId });
  assert.equal(extracted.result.stage, "unvalidated_extraction");
  assert.ok(extracted.result.text.length);
  const generated = await submit("answer", { messages: [
    { role: "system", content: "Answer from the evidence only. Give the version number." },
    { role: "user", content: "What version of abctools? Evidence: Version: 1.1.8" }
  ] });
  assert.match(generated.result.text, /1\.1\.8/);
  const usage = (await pool.query(`SELECT operation,count(*)::int AS calls,sum(cost_usd)::float AS api_cost_usd
    FROM phase2_model_usage WHERE request_id=ANY($1::uuid[]) GROUP BY operation`, [ids])).rows;
  assert.equal(usage.find(r => r.operation === "generation").calls, 2);
  assert.equal(Number((await pool.query("SELECT count(*) FROM phase2_chunk_embeddings WHERE chunk_id=$1", [chunkId])).rows[0].count), 1);
  console.log(JSON.stringify({ status: "passed", backend: "real_ollama", dimensions: embedded.result.vector.length,
    cacheHit: reuse.cache_hits, generation: generated.result.text, extractionStage: extracted.result.stage,
    indexingStage: prepared.result.stage, usage }));
} finally {
  worker.kill("SIGTERM");
  await new Promise<void>(resolve => {
    if (worker.exitCode !== null) return resolve();
    const timeout = setTimeout(() => { worker.kill("SIGKILL"); resolve(); }, 5000);
    worker.once("exit", () => { clearTimeout(timeout); resolve(); });
  });
  await boss.stop();
  await pool.query("DELETE FROM phase2_requests WHERE id=ANY($1::uuid[])", [ids]);
  await pool.query("DELETE FROM phase2_chunks WHERE id=$1", [chunkId]);
  await pool.query("DELETE FROM phase2_index_state WHERE config_hash=$1", [configHash]);
  await pool.end();
}
