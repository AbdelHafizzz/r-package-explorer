import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { pool } from "../src/store.ts";

const base = process.env.API_BASE_URL || "http://api:3000";
const tokens: string[] = [];
let requestId: string | undefined;
let cache: { modelKey: string; inputHash: string } | undefined;
async function login(role: string, password: string | undefined) {
  const response = await fetch(base + "/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ role, password }) });
  assert.equal(response.status, 200);
  const value = await response.json() as { token: string };
  tokens.push(value.token);
  return value.token;
}
async function post(token: string, value: unknown) {
  return fetch(base + "/phase2/requests", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(value) });
}
try {
  assert.equal((await fetch(base + "/phase2/requests/" + randomUUID())).status, 401);
  const admin = await login("admin", process.env.ADMIN_PASSWORD);
  const viewer = await login("viewer", process.env.VIEWER_PASSWORD);
  const body = { kind: "embed_query", payload: { text: `search_query: R package verification ${randomUUID()}` }, cacheIdentity: { test: randomUUID() } };
  assert.equal((await post(viewer, body)).status, 403);
  assert.equal((await post(admin, { ...body, payload: { text: "" } })).status, 400);
  const submitted = await post(admin, body);
  assert.equal(submitted.status, 202);
  const request = await submitted.json() as { id: string; statusUrl: string };
  requestId = request.id;
  assert.equal(request.statusUrl, `/phase2/requests/${requestId}`);
  const duplicate = await (await post(admin, body)).json() as { id: string; deduplicated: boolean };
  assert.equal(duplicate.id, requestId);
  assert.equal(duplicate.deduplicated, true);
  const deadline = Date.now() + 180_000;
  let completed = false;
  while (Date.now() < deadline) {
    const response = await fetch(base + request.statusUrl, { headers: { authorization: `Bearer ${viewer}` } });
    assert.equal(response.status, 200);
    const row = await response.json() as { status: string; payload?: unknown; error?: string; cache_hits: number; result?: { vector: number[]; modelKey: string; inputHash: string } };
    assert.equal(row.payload, undefined);
    if (row.status === "failed") throw new Error(row.error);
    if (row.status === "succeeded") {
      assert.equal(row.result?.vector.length, 768);
      assert.equal(row.cache_hits, 1);
      cache = row.result;
      completed = true;
      break;
    }
    await delay(500);
  }
  assert.ok(completed, "API request must reach a successful terminal state");
  assert.equal(Number((await pool.query("SELECT count(*) FROM phase2_model_usage WHERE request_id=$1", [requestId])).rows[0].count), 1);
  console.log(JSON.stringify({ status: "passed", unauthorized: 401, viewerSubmission: 403, invalidPayload: 400,
    submission: 202, viewerPolling: 200, duplicateReused: true, dimensions: 768, usageRows: 1 }));
} finally {
  if (requestId) await pool.query("DELETE FROM phase2_requests WHERE id=$1", [requestId]);
  if (cache) await pool.query("DELETE FROM phase2_embedding_cache WHERE model_key=$1 AND input_hash=$2", [cache.modelKey, cache.inputHash]);
  for (const token of tokens) await pool.query("DELETE FROM sessions WHERE token_hash=$1", [createHash("sha256").update(token).digest("hex")]);
  await pool.end();
}
