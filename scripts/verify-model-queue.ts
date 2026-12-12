// Run in a development container with no other phase2-model consumers.
// Uses a local fake Ollama endpoint; no model weights or external inference required.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { boss, configure, pool } from "../src/store.ts";
import { enqueueModelRequest, getModelRequest } from "../src/phase2-requests.ts";

const calls = new Map<string, number>();
const mockDigest = randomUUID().replaceAll("-", "").repeat(2);
const server = createServer(async (req, res) => {
  if (req.url === "/api/tags") {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ models: [{ name: process.env.EMBEDDING_MODEL || "nomic-embed-text:latest", digest: mockDigest }] }));
    return;
  }
  let body = "";
  for await (const chunk of req) body += chunk;
  const input = JSON.parse(body).input.replace(/^(search_query|search_document): /, "");
  const attempt = (calls.get(input) || 0) + 1;
  calls.set(input, attempt);
  if (input === "fail" || (input === "retry" && attempt === 1)) {
    res.writeHead(503).end();
  } else {
    if (input === "slow" || input === "shared") await delay(300);
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ embeddings: [[0.25, -0.5, 0.75]], prompt_eval_count: 2 }));
  }
});
await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
const address = server.address();
assert.ok(address && typeof address !== "string");
const worker = spawn(process.execPath, ["--experimental-strip-types", "src/worker.ts"], {
  env: { ...process.env, MODEL_WORKER_CONCURRENCY: "2", OLLAMA_BASE_URL: `http://127.0.0.1:${address.port}` },
  stdio: ["ignore", "pipe", "pipe"]
});
let workerLog = "";
worker.stdout.on("data", chunk => { workerLog += chunk; });
worker.stderr.on("data", chunk => { workerLog += chunk; });
const ids: string[] = [];
async function terminal(id: string) {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    const row = await getModelRequest(id);
    if (["succeeded", "failed"].includes(row.status)) return row;
    await delay(500);
  }
  throw new Error(`Request timed out; worker log: ${workerLog}`);
}
try {
  await configure();
  const run = randomUUID();
  const request = (text: string) => ({ kind: "embed_query" as const, payload: { text }, cacheIdentity: { run, text, model: "mock", version: 1 } });
  const duplicates = await Promise.all(Array.from({ length: 8 }, () => enqueueModelRequest(request("retry"))));
  ids.push(duplicates[0].id);
  assert.equal(new Set(duplicates.map(row => row.id)).size, 1);
  assert.equal(duplicates.filter(row => !row.deduplicated).length, 1);
  const success = await terminal(ids[0]);
  assert.equal(success.status, "succeeded");
  assert.equal(success.attempts, 2);
  assert.deepEqual(success.result.vector, [0.25, -0.5, 0.75]);
  const usage = (await pool.query("SELECT * FROM phase2_model_usage WHERE request_id=$1", [ids[0]])).rows;
  assert.equal(usage.length, 1);
  assert.equal(Number(usage[0].cost_usd), 0);
  assert.equal(usage[0].cost_basis, "local_zero_api_cost");
  await boss.send("phase2-model", { requestId: ids[0] });
  await delay(3000);
  assert.equal(calls.get("retry"), 2, "successful duplicate delivery must not invoke model again");
  const failure = await enqueueModelRequest(request("fail"));
  ids.push(failure.id);
  const failed = await terminal(failure.id);
  assert.equal(failed.status, "failed");
  assert.equal(failed.attempts, 3);
  assert.match(failed.error, /503/);
  const slow = await enqueueModelRequest(request("slow"));
  ids.push(slow.id);
  await boss.send("phase2-model", { requestId: slow.id });
  await terminal(slow.id);
  await delay(1000);
  assert.equal(calls.get("slow"), 1, "concurrent deliveries must share the request lock");
  const shared = await Promise.all([1, 2].map(identity => enqueueModelRequest({
    kind: "embed_query", payload: { text: "shared" }, cacheIdentity: { run, identity }
  })));
  ids.push(...shared.map(r => r.id));
  const sharedResults = await Promise.all(shared.map(r => terminal(r.id)));
  assert.equal(calls.get("shared"), 1, "different requests with equal inputs must share the embedding cache");
  assert.equal(sharedResults.reduce((sum, r) => sum+r.cache_hits, 0), 1);
  console.log(JSON.stringify({ status: "passed", concurrentSubmissions: 8, successAttempts: success.attempts,
    failedAttempts: failed.attempts, usageRows: usage.length, duplicateDeliveryCalls: calls.get("retry"),
    concurrentDeliveryCalls: calls.get("slow"), sharedCacheCalls: calls.get("shared"), backend: "mock" }));
} finally {
  worker.kill("SIGTERM");
  await new Promise<void>(resolve => {
    if (worker.exitCode !== null) return resolve();
    const timeout = setTimeout(() => { worker.kill("SIGKILL"); resolve(); }, 5000);
    worker.once("exit", () => { clearTimeout(timeout); resolve(); });
  });
  await boss.stop();
  // Only this run's synthetic request rows are removed; corpus rows are untouched.
  await pool.query("DELETE FROM phase2_requests WHERE id=ANY($1::uuid[])", [ids]);
  await pool.query("DELETE FROM phase2_embedding_cache WHERE model_key IN (SELECT key FROM phase2_embedding_models WHERE digest=$1)", [mockDigest]);
  await pool.query("DELETE FROM phase2_embedding_models WHERE digest=$1", [mockDigest]);
  await pool.end();
  server.closeAllConnections();
  server.close();
}
