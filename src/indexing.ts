import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { chunkDocument, eligiblePackage, type ChunkSettings } from "./chunking.ts";
import { enqueueInTransaction } from "./phase2-requests.ts";
import { transaction } from "./store.ts";
import type { Content } from "./document.ts";

export type IndexConfig = { chunking: ChunkSettings; model: { name: string; embeddingModel: string;
  generationModel: string; revision: string }; embeddingDigest: string };

export async function dispatchIndexOutbox() {
  return transaction(async c => {
    const events = (await c.query(`SELECT o.*,p.hash,p.version,p.removed,k.configuration FROM phase2_index_outbox o
      JOIN pages p ON p.id=o.page_id JOIN phase2_index_configs k ON k.hash=o.config_hash
      WHERE o.dispatched_at IS NULL ORDER BY o.page_id LIMIT 50 FOR UPDATE OF o SKIP LOCKED`)).rows;
    for (const e of events) {
      if (!e.removed && e.version === e.document_version) {
        // A restored page may have the same version: include the outbox lifecycle in request identity.
        await enqueueInTransaction(c, "index_page", { pageId: e.page_id, configHash: e.config_hash,
          _documentVersion: e.version, _documentHash: e.hash, _modelConfig: e.configuration.model },
        { pageId: e.page_id, configHash: e.config_hash, event: e.event_id }, true);
      }
      await c.query(`UPDATE phase2_index_outbox SET dispatched_at=now()
        WHERE page_id=$1 AND document_version=$2 AND config_hash=$3`, [e.page_id,e.document_version,e.config_hash]);
    }
    return events.length;
  });
}

export async function indexPage(c: PoolClient, payload: Record<string, unknown>) {
  const config = (await c.query("SELECT configuration FROM phase2_index_configs WHERE hash=$1", [payload.configHash])).rows[0]?.configuration as IndexConfig | undefined;
  if (!config) throw new Error("Unknown indexing configuration; register it before submission");
  const row = (await c.query(`SELECT p.id,p.url,p.version,p.hash,p.removed,v.title,v.blocks,v.fields,v.links
    FROM pages p JOIN versions v ON (v.page_id,v.version)=(p.id,p.version) WHERE p.id=$1 FOR SHARE OF p`, [payload.pageId])).rows[0];
  if (!row || row.removed || row.version !== payload._documentVersion || row.hash !== payload._documentHash) {
    return { result: { stage: "superseded", pageId: payload.pageId } };
  }
  const eligible = Boolean(eligiblePackage(row.url));
  const existingState=(await c.query(`SELECT status FROM phase2_index_state
    WHERE page_id=$1 AND document_version=$2 AND config_hash=$3`,[row.id,row.version,payload.configHash])).rows[0];
  if (eligible && existingState?.status === "ready") return { result: { stage:"ready",reused:true,
    pageId:row.id,documentVersion:row.version,configHash:payload.configHash } };
  await c.query(`INSERT INTO phase2_index_state(page_id,document_version,document_hash,config_hash,status)
    VALUES($1,$2,$3,$4,$5) ON CONFLICT(page_id,document_version,config_hash) DO UPDATE
    SET status=excluded.status,error=NULL,updated_at=now()`, [row.id,row.version,row.hash,payload.configHash,eligible ? "running" : "excluded"]);
  if (!eligible) return { result: { stage: "excluded", pageId: row.id } };
  let chunks = (await c.query(`SELECT id,content FROM phase2_chunks
    WHERE page_id=$1 AND document_version=$2 AND config_hash=$3 ORDER BY ordinal`,[row.id,row.version,payload.configHash])).rows;
  if (!chunks.length) {
    const generated = chunkDocument(row as Content, row.url, config.chunking);
    if (!generated.length) throw new Error("No indexable content");
    for (const [ordinal, chunk] of generated.entries()) {
      const inserted = (await c.query(`INSERT INTO phase2_chunks(id,page_id,document_version,document_hash,config_hash,
      ordinal,content,content_hash,heading_path,source_locator) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
      RETURNING id,content`,
    [randomUUID(),row.id,row.version,row.hash,payload.configHash,ordinal,chunk.content,chunk.contentHash,
      JSON.stringify(chunk.headingPath),JSON.stringify(chunk.sourceLocator)])).rows[0];
      chunks.push(inserted);
    }
  }
  for (const chunk of chunks) {
    await enqueueInTransaction(c, "embed_chunk", { chunkId: chunk.id, text: chunk.content,
      _indexConfigHash: payload.configHash, _modelConfig: config.model, _expectedEmbeddingDigest: config.embeddingDigest },
    { chunkId: chunk.id, configHash: payload.configHash }, true);
  }
  await refreshIndexState(c, row.id, row.version, payload.configHash as string);
  return { result: { stage: "chunked", pageId: row.id, documentVersion: row.version,
    configHash: payload.configHash, chunks: chunks.length } };
}

export async function refreshIndexState(c: PoolClient, pageId: string, version: number, configHash: string) {
  // Lock the shared state so parallel final embeddings cannot miss each other's completion.
  await c.query(`SELECT 1 FROM phase2_index_state WHERE page_id=$1 AND document_version=$2 AND config_hash=$3 FOR UPDATE`,
    [pageId,version,configHash]);
  await c.query(`UPDATE phase2_index_state s SET status='ready',error=NULL,updated_at=now()
    WHERE s.page_id=$1 AND s.document_version=$2 AND s.config_hash=$3 AND s.status<>'excluded'
    AND EXISTS(SELECT 1 FROM phase2_chunks c WHERE (c.page_id,c.document_version,c.config_hash)=(s.page_id,s.document_version,s.config_hash))
    AND NOT EXISTS(SELECT 1 FROM phase2_chunks c WHERE (c.page_id,c.document_version,c.config_hash)=(s.page_id,s.document_version,s.config_hash)
      AND NOT EXISTS(SELECT 1 FROM phase2_chunk_embeddings e
        JOIN phase2_embedding_models m ON m.key=e.model_key JOIN phase2_index_configs k ON k.hash=c.config_hash
        WHERE e.chunk_id=c.id AND m.digest=k.configuration->>'embeddingDigest'
        AND m.model=k.configuration->'model'->>'embeddingModel'
        AND m.provider=k.configuration->'model'->>'name'
        AND m.preprocessing_version=(k.configuration->'model'->>'revision')||'/task-prefix-v1'))`, [pageId,version,configHash]);
}

export async function failIndexRequest(c: PoolClient, requestId: string) {
  await c.query(`UPDATE phase2_index_state s SET status='failed',error=r.error,updated_at=now()
    FROM phase2_requests r WHERE r.id=$1 AND r.status='failed' AND s.status IN ('pending','running') AND (
      (r.kind='index_page' AND s.page_id=(r.payload->>'pageId')::bigint
        AND s.document_version=(r.payload->>'_documentVersion')::int AND s.config_hash=r.payload->>'configHash') OR
      (r.kind='embed_chunk' AND EXISTS(SELECT 1 FROM phase2_chunks c WHERE c.id=(r.payload->>'chunkId')::uuid
        AND (c.page_id,c.document_version,c.config_hash)=(s.page_id,s.document_version,s.config_hash))))`, [requestId]);
}
