import { dispatchIndexOutbox, failIndexRequest } from "./indexing.ts";
import { advanceRagRequests } from "./rag-requests.ts";
import { advanceGraphExtraction } from "./graph-extraction.ts";
import { hostname } from "node:os";
import { boss, configure, pool, queue, transaction, settle, type Task } from "./store.ts";
import { processTask } from "./crawl.ts";
import { fetchPage } from "./fetch-and-save.ts";
import { runPhase2Job } from "./phase2-worker.ts";
async function main() {
  await configure();
  const id = hostname();
  const beat = () => pool.query("INSERT INTO workers VALUES($1,now()) ON CONFLICT(id) DO UPDATE SET seen=now()", [id]);
  await beat();
  const timer = setInterval(() => beat().catch(console.error), 5000);
  await boss.createQueue("fetch-page");
  await boss.work<{
    url: string;
  }>("fetch-page", {
    includeMetadata: true
  }, async ([job]) => {
    console.log("Claim local job", job.id, "attempt", job.retryCount + 1);
    await fetchPage(job.data.url, job.id);
    if (new URL(job.data.url).searchParams.has("crash-demo") && job.retryCount === 0) {
      console.log("Committed before acknowledgement", job.id, "kill container", id);
      await new Promise(r => setTimeout(r, 45000));
    }
  });
  await boss.work<Task>(queue, {
    includeMetadata: true
  }, async ([job]) => {
    const t = job.data;
    await pool.query("UPDATE frontier SET attempts=greatest(attempts,$2) WHERE job_id=$1", [t.key, job.retryCount + 1]);
    console.log("Claim", id, t.key, t.url, "attempt", job.retryCount + 1);
    try {
      await processTask(t);
      if (t.site === "local-crash" && job.retryCount === 0) {
        console.log("Committed before acknowledgement", job.id, "kill container", id);
        await new Promise(resolve => setTimeout(resolve, 45000));
      }
    } catch (e) {
      await pool.query("UPDATE frontier SET error=$2 WHERE job_id=$1", [t.key, String(e)]);
      throw e;
    }
  });
  await boss.work<Task>("crawl-dead", async ([job]) => {
    const t = job.data;
    await transaction(async c => {
      const f = (await c.query("SELECT state,attempts,error FROM frontier WHERE job_id=$1", [t.key])).rows[0];
      if (!f || f.state !== "queued") return;
      const reason = f.error || "Worker exceeded its lease";
      await c.query("INSERT INTO dead_jobs VALUES($1,$2,$3,$4,$5,NULL) ON CONFLICT DO NOTHING", [t.key, t.run, t.url, f.attempts, reason]);
      await settle(c, t, "failed", reason);
    });
  });
  await boss.work<{ requestId: string }>("phase2-model", {
    includeMetadata: true,
    batchSize: 10,
    pollingIntervalSeconds: 0.5,
    localConcurrency: Number(process.env.MODEL_WORKER_CONCURRENCY || 1)
  }, async jobs => {
    // Finish every claimed job before reporting a batch failure. Successful
    // siblings are idempotent on redelivery; rejected siblings retain retries/DLQ.
    const results = await Promise.allSettled(jobs.map(job => runPhase2Job(job.data.requestId, job.retryCount + 1)));
    const failed = results.find(result => result.status === "rejected");
    if (failed?.status === "rejected") throw failed.reason;
  });
  await boss.work<{ requestId: string }>("phase2-model-dead", async ([job]) => {
    await transaction(async c => {
    await c.query(`UPDATE phase2_requests SET status='failed',
      error=coalesce(error,'Model worker exceeded its lease'),finished_at=now(),updated_at=now()
      WHERE id=$1 AND status IN ('queued','running')`, [job.data.requestId]);
    await failIndexRequest(c, job.data.requestId);
    });
  });
  let dispatching = false;
  const dispatch = async () => {
    if (dispatching) return;
    dispatching = true;
    try { await dispatchIndexOutbox(); await advanceRagRequests(); await advanceGraphExtraction(); } catch (error) { console.error("Worker dispatch", error); }
    finally { dispatching = false; }
  };
  await dispatch();
  const indexTimer = setInterval(() => void dispatch(), 2000);
  console.log("Worker ready", id);
  process.once("SIGTERM", async () => {
    clearInterval(timer);
    clearInterval(indexTimer);
    await pool.query("DELETE FROM workers WHERE id=$1", [id]).catch(console.error);
    await boss.stop();
    await pool.end();
  });
}
main().catch(e => {
  console.error(e);
  process.exit(1);
});
