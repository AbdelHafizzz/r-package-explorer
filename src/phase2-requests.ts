import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { boss, pool, transaction } from "./store.ts";
import { hashModelInput } from "./model-provider.ts";
import { modelConfiguration, validateModelRequest, type Phase2RequestKind } from "./phase2-jobs.ts";

export type { Phase2RequestKind } from "./phase2-jobs.ts";
const queueName = "phase2-model";

export async function enqueueModelRequest(input: {
  kind: Phase2RequestKind;
  payload: Record<string, unknown>;
  cacheIdentity: Record<string, unknown>;
}) {
  validateModelRequest(input.kind, input.payload);
  const payload = { ...input.payload, _modelConfig: modelConfiguration() };
  return transaction(async client => {
    if (input.kind === "index_page") {
      const document = (await client.query("SELECT version,hash FROM pages WHERE id=$1 AND NOT removed", [input.payload.pageId])).rows[0];
      if (!document || !document.hash) throw new Error("No current document available for indexing");
      Object.assign(payload, { _documentVersion: document.version, _documentHash: document.hash });
    }
    return enqueueInTransaction(client, input.kind, payload, input.cacheIdentity);
  });
}

export async function enqueueInTransaction(client: PoolClient, kind: Phase2RequestKind,
  payload: Record<string, unknown>, identity: Record<string, unknown>, retryFailed = false) {
  validateModelRequest(kind, payload);
  const idempotencyKey = hashModelInput({ kind, identity, payload });
  // Serialize matching submissions, including the first insert where no row exists yet.
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [idempotencyKey]);
  const existing = await client.query<{ id: string; status: string; result: {stage?: string} | null }>(
    "SELECT id,status,result FROM phase2_requests WHERE idempotency_key=$1 FOR UPDATE", [idempotencyKey]);
  if (existing.rowCount) {
    if (retryFailed && (existing.rows[0].status === "failed" || existing.rows[0].result?.stage === "superseded")) {
      await client.query("UPDATE phase2_requests SET status='queued',result=NULL,error=NULL,finished_at=NULL WHERE id=$1", [existing.rows[0].id]);
      await boss.send(queueName, { requestId: existing.rows[0].id }, {
        db: { executeSql: (query, values) => client.query(query, values) }
      });
      return { id: existing.rows[0].id, status: "queued", deduplicated: false };
    }
    await client.query("UPDATE phase2_requests SET cache_hits=cache_hits+1 WHERE id=$1", [existing.rows[0].id]);
    return { id: existing.rows[0].id, status: existing.rows[0].status, deduplicated: true };
  }
  const id = randomUUID();
  await client.query(`INSERT INTO phase2_requests(id,kind,payload,idempotency_key)
    VALUES($1,$2,$3,$4)`, [id, kind, JSON.stringify(payload), idempotencyKey]);
  await boss.send(queueName, { requestId: id }, {
    id,
    db: { executeSql: (query, values) => client.query(query, values) }
  });
  return { id, status: "queued", deduplicated: false };
}

export async function getModelRequest(id: string) {
  const result = await pool.query(`SELECT id,kind,status,result,error,attempts,cache_hits,created_at,started_at,finished_at
    FROM phase2_requests WHERE id=$1`, [id]);
  return result.rows[0] ?? null;
}
