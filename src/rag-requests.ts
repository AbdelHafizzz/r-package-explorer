import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { PoolClient } from "pg";
import { pool, transaction } from "./store.ts";
import { enqueueInTransaction } from "./phase2-requests.ts";
import { modelConfiguration } from "./phase2-jobs.ts";
import { createModelProvider, hashModelInput } from "./model-provider.ts";
import { corpusState, hybridSearch } from "./hybrid-search.ts";
import {graphState,graphEvidence,type Subgraph} from "./graph-retrieval.ts";
import { parseRagInput, retrievalSettings, generationOptions, promptIdentity, validateDraft, supportedDraft,
  refusalText, type Evidence, type Draft } from "./rag-contract.ts";

export async function submitRagRequest(kind: "search" | "ask", value: unknown, ownerKey: string) {
  const input = parseRagInput(value,kind);
  const [baseAnswerPrompt,verifyPrompt] = await Promise.all([
    readFile("prompts/rag-answer-v1.txt","utf8"),readFile("prompts/rag-verify-v1.txt","utf8")]);
  const answerPrompt=baseAnswerPrompt+(input.mode==='graph'?"\n"+await readFile("prompts/graph-answer-v1.txt","utf8"):"");
  return transaction(async c => {
    const hash = input.configHash || process.env.RAG_INDEX_CONFIG;
    const config = (await c.query(`SELECT hash,configuration FROM phase2_index_configs WHERE active
      AND ($1::text IS NULL AND name='compact' OR hash=$1) ORDER BY created_at DESC,hash LIMIT 1`,[hash || null])).rows[0];
    if (!config) throw new Error("Invalid or unavailable index configuration");
    if(input.mode==='graph' && !(await graphState(c,{configHash:config.hash,sites:input.sites})).available)throw new Error("Invalid graph configuration: build the graph index first");
    const inputHash = hashModelInput({kind,question:input.question,sites:input.sites,configHash:config.hash,limit:input.limit,mode:input.mode,depth:input.depth});
    const idempotencyKey = input.idempotencyKey ? hashModelInput({ownerKey,key:input.idempotencyKey}) : null;
    if (idempotencyKey) {
      await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,5))",[idempotencyKey]);
      const old = (await c.query("SELECT id,status,input_hash FROM phase2_rag_requests WHERE idempotency_key=$1",[idempotencyKey])).rows[0];
      if (old) {
        if (old.input_hash !== inputHash) throw new Error("Invalid idempotencyKey: already used for different input");
        return {id:old.id,status:old.status,deduplicated:true,statusUrl:`/rag/requests/${old.id}`};
      }
    }
    const id = randomUUID();
    const settings = { ...retrievalSettings,limit:input.limit,depth:input.depth,answerPrompt,verifyPrompt,generationOptions,
      promptHash:promptIdentity(answerPrompt,verifyPrompt) };
    await c.query(`INSERT INTO phase2_rag_requests(id,owner_key,idempotency_key,input_hash,kind,question,sites,config_hash,settings,generation_config,mode)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,[id,ownerKey,idempotencyKey,inputHash,kind,input.question,input.sites,config.hash,settings,modelConfiguration(),input.mode]);
    return {id,status:"queued",deduplicated:false,statusUrl:`/rag/requests/${id}`};
  });
}

export async function getRagRequest(id: string, ownerKey: string, admin = false) {
  return transaction(async c => {
    // One snapshot prevents a read from mixing a result with a concurrent page update.
    await c.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
    const r = (await c.query("SELECT * FROM phase2_rag_requests WHERE id=$1 AND (owner_key=$2 OR $3)",[id,ownerKey,admin])).rows[0];
    if (!r) return null;
    const snapshot = r.corpus_signature ? await corpusState(c,r.config_hash,r.sites) : null;
    const graphSnapshot=r.graph_signature?await graphState(c,{configHash:r.config_hash,sites:r.sites}):null;
    const stale = (snapshot && snapshot.signature !== r.corpus_signature)||(graphSnapshot && graphSnapshot.signature!==r.graph_signature);
    return { id:r.id,kind:r.kind,question:r.question,mode:r.mode,sites:r.sites,configHash:r.config_hash,
      status:stale ? "stale" : r.status,createdAt:r.created_at,updatedAt:r.updated_at,
      generationAttempts:r.generation_attempts,validationFailures:r.validation_errors.length,
      error:stale ? "The corpus changed. Resubmit to retrieve current evidence." : r.error,
      result:stale ? null : r.result };
  });
}

type RagRow = {
  id: string; kind: "search" | "ask"; mode:"rag"|"graph"; graph_signature:string|null;subgraph:Subgraph|null; question: string; sites: string[]; config_hash: string;
  settings: typeof retrievalSettings & {limit:number;depth:number;answerPrompt:string;verifyPrompt:string;
    generationOptions:typeof generationOptions;promptHash:string};
  generation_config: ReturnType<typeof modelConfiguration>; generation_digest: string | null;
  status: string; corpus_signature: string | null; created_at: Date;
  embedding_request_id: string | null; generation_request_id: string | null; validation_request_id: string | null;
  generation_attempts: number; evidence: Evidence[]; draft: Draft | null;
};
async function linkStep(c: PoolClient, requestId: string, childId: string, stage: string, attempt: number) {
  await c.query(`INSERT INTO phase2_rag_steps(request_id,model_request_id,stage,attempt)
    VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`,[requestId,childId,stage,attempt]);
}
async function finish(c: PoolClient, r: RagRow, draft: Draft | null, reason?: string) {
  const refused = r.kind === "ask" && (!draft || !draft.answerable);
  const claims = draft?.answerable ? draft.claims : [];
  const result = { mode:r.mode,question:r.question,refused,...(r.mode==='graph'?{subgraph:r.subgraph}:{}),
    ...(r.kind === "ask" ? { answer:refused ? refusalText : claims.map(claim=>
      `${claim.text} ${claim.citations.map(ref=>`[${ref.id}]`).join(" ")}`).join("\n"),claims,
      citations:claims.flatMap(claim=>claim.citations),refusalReason:refused ? reason || "insufficient_evidence" : null } : {}),
    retrieval:{method:r.mode==='graph'?'graph-hybrid-v1':r.settings.version,rrfK:r.settings.rrfK,configHash:r.config_hash,
      corpusSignature:r.corpus_signature,results:r.evidence} };
  await c.query("UPDATE phase2_rag_requests SET status='succeeded',result=$2,error=NULL,finished_at=now(),updated_at=now() WHERE id=$1",
    [r.id,JSON.stringify(result)]);
}

async function generate(c: PoolClient, r: RagRow, repair?: string) {
  const evidence = (r.evidence as Evidence[]).map(e=>({evidenceId:e.evidenceId,site:e.site,sourceUrl:e.sourceUrl,
    documentVersion:e.documentVersion,title:e.title,headingPath:e.headingPath,content:e.content}));
  const child = await enqueueInTransaction(c,"answer",{
    messages:[{role:"system",content:r.settings.answerPrompt},{role:"user",content:JSON.stringify({question:r.question,evidence,
      ...(r.subgraph?{graph:{edges:r.subgraph.edges.slice(0,40).map(e=>({type:e.type,
        source:r.subgraph!.nodes.find(n=>n.id===e.source)?.name,target:r.subgraph!.nodes.find(n=>n.id===e.target)?.name,props:e.props,
        proofs:e.evidence.map(p=>({evidenceId:r.evidence.find(row=>row.chunkId===p.chunkId)?.evidenceId,quote:p.quote}))})),truncated:r.subgraph.truncated||r.subgraph.edges.length>40},
        graphInstruction:"Graph relationships guide joins. Cite supporting chunks for every hop. An incomplete neighborhood cannot establish an exhaustive list."}:{}),
      ...(repair ? {validationFeedback:repair,instruction:"Return a corrected fully supported answer or refuse."} : {})})}],
    _modelConfig:r.generation_config,_expectedGenerationDigest:r.generation_digest,
    _generationOptions:r.settings.generationOptions
  },{task:"rag-answer",promptHash:r.settings.promptHash,corpusSignature:r.corpus_signature,attempt:r.generation_attempts+1},true);
  await linkStep(c,r.id,child.id,"generation",r.generation_attempts+1);
  await c.query(`UPDATE phase2_rag_requests SET status='generating',generation_request_id=$2,
    generation_attempts=generation_attempts+1,draft=NULL,validation_request_id=NULL WHERE id=$1`,[r.id,child.id]);
}

async function rejectDraft(c: PoolClient, r: RagRow, reason: string) {
  await c.query("UPDATE phase2_rag_requests SET validation_errors=validation_errors || $2::jsonb WHERE id=$1",
    [r.id,JSON.stringify([reason])]);
  if (r.generation_attempts < 2) await generate(c,r,reason);
  else await finish(c,r,null,"citation_validation_failed");
}

async function advance(c: PoolClient, r: RagRow) {
  const config = (await c.query("SELECT configuration,active FROM phase2_index_configs WHERE hash=$1",[r.config_hash])).rows[0];
  if (!config?.active) throw new Error("Index configuration is inactive; resubmit with an active configuration");
  const snapshot = await corpusState(c,r.config_hash,r.sites);
  const gs=r.mode==='graph'?await graphState(c,{configHash:r.config_hash,sites:r.sites}):null;
  if (r.corpus_signature && (snapshot.signature !== r.corpus_signature || (r.graph_signature && gs?.signature!==r.graph_signature))) {
    await c.query("UPDATE phase2_rag_requests SET status='stale',error='The corpus changed. Resubmit to retrieve current evidence.',finished_at=now() WHERE id=$1",[r.id]);
    return;
  }
  if (r.status === "queued" || r.status === "indexing_pending") {
    if(gs && !gs.available)throw new Error("Graph configuration is unavailable; rebuild the graph index");
    if (snapshot.pending || gs?.pending) {
      if (Date.now()-new Date(r.created_at).getTime()>10*60_000) throw new Error("Indexing did not become ready within ten minutes");
      await c.query("UPDATE phase2_rag_requests SET status='indexing_pending',error='Waiting for the selected corpus to finish indexing' WHERE id=$1",[r.id]);
      return;
    }
    r.corpus_signature = snapshot.signature;
    r.graph_signature=gs?.signature||null;
    await c.query("UPDATE phase2_rag_requests SET corpus_signature=$2,graph_signature=$3,error=NULL WHERE id=$1",[r.id,snapshot.signature,r.graph_signature]);
    if (!snapshot.ready) return finish(c,r,null,"no_evidence");
    // Metadata resolution happens in a worker, never inside the submission API.
    const digest = r.kind === "ask" ? await createModelProvider(r.generation_config.name).modelDigest(r.generation_config.generationModel) : null;
    const child = await enqueueInTransaction(c,"embed_query",{text:r.question,_modelConfig:config.configuration.model,
      _expectedEmbeddingDigest:config.configuration.embeddingDigest},{task:"rag-query",configHash:r.config_hash},true);
    await linkStep(c,r.id,child.id,"embedding",1);
    await c.query(`UPDATE phase2_rag_requests SET status='embedding',embedding_request_id=$2,generation_digest=$3 WHERE id=$1`,[r.id,child.id,digest]);
    return;
  }
  const childId = r.status === "embedding" ? r.embedding_request_id : r.status === "generating" ? r.generation_request_id : r.validation_request_id;
  const child = (await c.query("SELECT status,result,error FROM phase2_requests WHERE id=$1",[childId])).rows[0];
  if (!child) throw new Error("Missing queued model request");
  if (child.status === "failed") {
    await c.query("UPDATE phase2_rag_requests SET status='failed',error=$2,finished_at=now() WHERE id=$1",
      [r.id,`Queued ${r.status} job failed: ${child.error}`]);
    return;
  }
  if (child.status !== "succeeded") return;
  if (r.status === "embedding") {
    const expectedKey = hashModelInput({provider:config.configuration.model.name,model:config.configuration.model.embeddingModel,
      digest:config.configuration.embeddingDigest,revision:config.configuration.model.revision+"/task-prefix-v1"});
    if (child.result.modelKey !== expectedKey) throw new Error("Question embedding configuration mismatch");
    r.evidence = await hybridSearch(c,{question:r.question,sites:r.sites,configHash:r.config_hash,
      modelKey:child.result.modelKey,vector:child.result.vector,limit:r.settings.limit,
      maxEvidenceChars:r.kind === "ask" ? r.settings.maxEvidenceChars : undefined});
    if(r.mode==='graph') {
      const combined=await graphEvidence(c,r.question,{configHash:r.config_hash,sites:r.sites},r.evidence,r.settings.limit,r.settings.depth);
      r.evidence=combined.evidence;r.subgraph=combined.subgraph;
    }
    await c.query("UPDATE phase2_rag_requests SET evidence=$2,subgraph=$3 WHERE id=$1",[r.id,JSON.stringify(r.evidence),r.subgraph?JSON.stringify(r.subgraph):null]);
    if (r.kind === "search" || !r.evidence.length) return finish(c,r,null,"no_evidence");
    return generate(c,r);
  }
  if (r.status === "generating") {
    let draft: Draft;
    try { draft = validateDraft(child.result.text,r.evidence); }
    catch (error) { return rejectDraft(c,r,error instanceof Error ? error.message : "Invalid answer output"); }
    if (!draft.answerable) return finish(c,r,draft);
    const verifier = await enqueueInTransaction(c,"answer",{
      messages:[{role:"system",content:r.settings.verifyPrompt},{role:"user",content:JSON.stringify({question:r.question,
        claims:draft.claims.map(claim=>({id:claim.id,text:claim.text,citations:claim.citations.map(ref=>({evidenceId:ref.evidenceId,quote:ref.quote}))})),
        evidence:r.evidence.filter(e=>draft.claims.some(claim=>claim.citations.some(ref=>ref.evidenceId===e.evidenceId)))
          .map(e=>({evidenceId:e.evidenceId,site:e.site,title:e.title,content:e.content}))})}],
      _modelConfig:r.generation_config,_expectedGenerationDigest:r.generation_digest,
      _generationOptions:r.settings.generationOptions
    },{task:"rag-verify",promptHash:r.settings.promptHash,corpusSignature:r.corpus_signature},true);
    await linkStep(c,r.id,verifier.id,"validation",r.generation_attempts);
    await c.query("UPDATE phase2_rag_requests SET status='validating',draft=$2,validation_request_id=$3 WHERE id=$1",
      [r.id,JSON.stringify(draft),verifier.id]);
    return;
  }
  if (r.draft && supportedDraft(child.result.text,r.draft)) return finish(c,r,r.draft);
  return rejectDraft(c,r,"The claims were not fully supported or did not answer every part of the question");
}

// Durable state transitions and child jobs commit together; multiple workers use SKIP LOCKED.
export async function advanceRagRequests() {
  const ids = (await pool.query(`SELECT id FROM phase2_rag_requests WHERE status NOT IN ('succeeded','failed','stale')
    AND next_attempt_at<=now() ORDER BY updated_at LIMIT 20`)).rows;
  for (const {id} of ids) {
    try {
      await transaction(async c => {
        const r = (await c.query(`SELECT * FROM phase2_rag_requests WHERE id=$1
          AND status NOT IN ('succeeded','failed','stale') AND next_attempt_at<=now() FOR UPDATE SKIP LOCKED`,[id])).rows[0];
        if (!r) return;
        await c.query("UPDATE phase2_rag_requests SET updated_at=now() WHERE id=$1",[id]);
        await advance(c,r);
      });
    } catch (error) {
      const message = error instanceof Error ? error.message.slice(0,500) : "RAG workflow failed";
      await pool.query(`UPDATE phase2_rag_requests SET workflow_attempts=workflow_attempts+1,error=$2,
        status=CASE WHEN workflow_attempts>=2 THEN 'failed' ELSE status END,
        finished_at=CASE WHEN workflow_attempts>=2 THEN now() ELSE NULL END,
        next_attempt_at=now()+make_interval(secs=>power(2,workflow_attempts+1)::int),updated_at=now()
        WHERE id=$1 AND status NOT IN ('succeeded','failed','stale')`,[id,message]);
    }
  }
}
