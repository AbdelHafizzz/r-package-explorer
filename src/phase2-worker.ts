import { pool } from "./store.ts";
import { executeModelJob, type Phase2RequestKind } from "./phase2-jobs.ts";

export async function runPhase2Job(requestId: string, attempt: number) {
  const c = await pool.connect();
  let locked = false;
  let claimed = false;
  try {
    // A session lock spans inference and its commit. Duplicate deliveries cannot
    // race a running request, including deliveries from different queue job IDs.
    await c.query("SELECT pg_advisory_lock(hashtextextended($1,1))", [requestId]);
    locked = true;
    const claim = await c.query(`UPDATE phase2_requests SET status='running',attempts=attempts+1,
      started_at=coalesce(started_at,now()),updated_at=now(),error=NULL
      WHERE id=$1 AND status IN ('queued','running') RETURNING kind,payload,attempts`, [requestId]);
    if (!claim.rowCount) return;
    claimed = true;
    attempt = claim.rows[0].attempts;
    await c.query(`INSERT INTO phase2_model_attempts(request_id,attempt,status) VALUES($1,$2,'running')
      ON CONFLICT(request_id,attempt) DO UPDATE SET status='running',started_at=now(),finished_at=NULL,error=NULL`, [requestId, attempt]);
    const started = Date.now();
    await c.query("BEGIN");
    const output = await executeModelJob(c, claim.rows[0].kind as Phase2RequestKind, claim.rows[0].payload);
    if ("modelKey" in output.result) await c.query(`UPDATE phase2_embedding_cache SET request_id=coalesce(request_id,$3)
      WHERE model_key=$1 AND input_hash=$2`, [output.result.modelKey, output.result.inputHash, requestId]);
    await c.query(`UPDATE phase2_requests SET status='succeeded',result=$2,finished_at=now(),updated_at=now(),error=NULL WHERE id=$1`,
      [requestId, JSON.stringify(output.result)]);
    if ("cached" in output && output.cached) await c.query("UPDATE phase2_requests SET cache_hits=cache_hits+1 WHERE id=$1", [requestId]);
    if ("model" in output && output.model && !output.cached) {
      const inputTokens = output.usage?.inputTokens ?? null;
      const outputTokens = output.usage?.outputTokens ?? null;
      await c.query(`INSERT INTO phase2_model_usage(request_id,provider,model,operation,input_tokens,output_tokens,
        cost_usd,cost_basis,duration_ms) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [requestId, output.provider, output.model, output.operation, inputTokens, outputTokens,
        output.provider === "ollama" ? 0 : null, output.provider === "ollama" ? "local_zero_api_cost" : "unknown", Date.now()-started]);
    }
    await c.query(`UPDATE phase2_model_attempts SET status='succeeded',finished_at=now() WHERE request_id=$1 AND attempt=$2`, [requestId, attempt]);
    await c.query("COMMIT");
  } catch (error) {
    await c.query("ROLLBACK").catch(() => {});
    if (claimed) {
      const message = error instanceof Error ? error.message.slice(0, 1000) : "Model job failed";
      await c.query(`UPDATE phase2_requests SET status='queued',error=$2,updated_at=now() WHERE id=$1 AND status='running'`, [requestId, message]);
      await c.query(`UPDATE phase2_model_attempts SET status='failed',error=$3,finished_at=now()
        WHERE request_id=$1 AND attempt=$2`, [requestId, attempt, message]);
    }
    throw error;
  } finally {
    let discard = false;
    if (locked) await c.query("SELECT pg_advisory_unlock(hashtextextended($1,1))", [requestId]).catch(() => { discard = true; });
    c.release(discard);
  }
}
