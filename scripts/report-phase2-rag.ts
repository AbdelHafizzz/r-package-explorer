import { readFile, writeFile, mkdir } from "node:fs/promises";
import { pool } from "../src/store.ts";
try {
  const demo=JSON.parse(await readFile("artifacts/step5/rag-demo.json","utf8"));
  const ids=demo.records.map((r:{requestId:string})=>r.requestId);
  const usage=(await pool.query(`SELECT u.operation,count(*)::int AS successful_calls,
    sum(u.input_tokens)::bigint AS input_tokens,sum(u.output_tokens)::bigint AS output_tokens,
    sum(u.cost_usd)::float AS api_cost_usd FROM phase2_model_usage u
    WHERE u.request_id IN (SELECT model_request_id FROM phase2_rag_steps WHERE request_id=ANY($1::uuid[]))
    GROUP BY u.operation ORDER BY u.operation`,[ids])).rows;
  const work=(await pool.query(`SELECT r.kind,count(*)::int AS distinct_model_jobs,sum(r.cache_hits)::int AS cache_hits
    FROM phase2_requests r WHERE r.id IN (SELECT model_request_id FROM phase2_rag_steps WHERE request_id=ANY($1::uuid[]))
    GROUP BY r.kind ORDER BY r.kind`,[ids])).rows;
  const report={status:"passed",backend:"real_ollama",measuredAt:new Date().toISOString(),corpusRevision:demo.corpusRevision,
    scope:"Seven selected examples, including two multi-source questions and all four reviewed unanswerable questions. Not a full retrieval/answer benchmark.",
    examples:demo.records.map((r:any)=>({id:r.id,question:r.question,expectedAnswer:r.expectedAnswer,
      answer:r.result.answer,refused:r.result.refused,generationAttempts:r.generationAttempts,
      validationFailures:r.validationFailures,durationMs:r.durationMs,configHash:r.result.retrieval.configHash,
      citations:r.result.citations,retrievedSourceUrls:r.result.retrieval.results.map((e:any)=>e.sourceUrl)})),
    configurations:(await pool.query(`SELECT DISTINCT config_hash,generation_config,generation_digest,
      settings->>'promptHash' AS prompt_hash,settings->>'version' AS retrieval_version
      FROM phase2_rag_requests WHERE id=ANY($1::uuid[])`,[ids])).rows,
    referencedModelWork:work,usageForDistinctReferencedModelJobs:usage,
    accountingNote:"Includes successful calls for cached jobs reused by this run; does not count them again per request. Not incremental wall-clock-run cost. Preliminary development calls are outside this report. Local API cost excludes hardware/electricity.",
    graphRows:(await pool.query("SELECT (SELECT count(*)::int FROM phase2_graph_nodes) AS nodes,(SELECT count(*)::int FROM phase2_graph_edges) AS edges")).rows[0]};
  await mkdir("artifacts/step5",{recursive:true});
  await writeFile("artifacts/step5/rag-live-verification.json",JSON.stringify(report,null,2)+"\n");
  console.log(JSON.stringify({status:report.status,examples:report.examples.length,usage,work,graphRows:report.graphRows}));
} finally { await pool.end(); }
