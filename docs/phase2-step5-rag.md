# Step 5: baseline hybrid RAG

Implemented on `phase2/step-05-hybrid-rag`. On December 13, 2026 the user authorized finishing, pushing, and continuing into Step 6. This step adds the backend question-to-cited-answer flow. Graph extraction, GraphRAG, the Ask UI, and the complete 30-question comparative evaluation remain later steps.

## Retrieval and configuration

`GET /search/hybrid?q=...` queues a question embedding and returns a request ID immediately. A worker combines two independently ranked lists:

1. Keyword candidates use the existing `pages.search_vector` and map matching pages to current chunks. A deterministic query-term normalizer removes common question words and forms an OR query. Exact package-name matches receive priority within this keyword channel; chunk and page text ranks then order the candidates. The existing Phase 1 `/search` behavior is unchanged.
2. Vector candidates use exact cosine distance over embeddings for the selected model/digest/preprocessing configuration and current chunks only. The selected index configuration also determines the question embedding model and task prefix.

Both lists use the same site filters, package-page eligibility rules, current-version view, and configuration hash. At most 60 candidates per channel feed reciprocal rank fusion: each rank contributes `1 / (60 + rank)`. The result exposes the fused score, each channel's rank/raw score, chunk text, document version/hash, heading path, source URL and original source locators. Duplicate chunk IDs are merged; at most three chunks per page are selected. Search defaults to five results; answers default to eight, with a 16,000-character evidence budget. Evidence chunks are included whole.

Pass an explicit `configHash` from `/phase2/index-configs` for reproducible comparisons. The default is `RAG_INDEX_CONFIG`, or the newest active `compact` configuration when that variable is empty. Both Step 4 configurations work independently; no graph tables or evaluation gold URLs enter retrieval. Source URLs in evaluation files are used only by verification, never as retrieval hints.

## Durable asynchronous workflow

`POST /ask` and hybrid search insert a durable `phase2_rag_requests` row. API handlers perform no inference or model metadata requests. Workers advance the workflow using row locks and `SKIP LOCKED`; each state transition and its child job enqueue commit atomically.

```mermaid
sequenceDiagram
  participant C as Client
  participant A as API
  participant W as Worker
  participant Q as Queued model jobs
  participant D as PostgreSQL
  C->>A: POST /ask (question, sites, configHash)
  A->>D: Save durable request
  A-->>C: 202 + statusUrl
  W->>D: Check index readiness and pin corpus signature
  W->>Q: Embed question
  Q-->>W: Cached or computed embedding
  W->>D: Keyword + vector retrieval and RRF
  W->>Q: Generate structured cited claims
  Q-->>W: Draft JSON
  W->>W: Validate IDs, exact quotes and schema
  W->>Q: Check claim support and question coverage
  Q-->>W: Support verdict
  W->>D: Save validated answer or refusal
  C->>A: GET statusUrl
  A->>D: Read result and recheck corpus signature
  A-->>C: Progress, current result, or stale
```

Progress states are `queued`, `indexing_pending`, `embedding`, `generating`, `validating`, `succeeded`, `failed`, and `stale`. Hybrid search skips generation/validation. If a selected eligible page is still indexing, the request waits rather than using an incomplete index to claim a fact is unsupported. A ten-minute readiness timeout becomes a visible processing failure. Model jobs retain pg-boss retries, backoff, dead letters and usage records. Orchestration errors get three attempts with backoff. A new submission can retry terminally failed child jobs while retaining successful cached work.

Question embeddings reuse the persistent embedding cache. Generation and support-check jobs reuse completed requests keyed by their exact prompts/messages, model configuration and installed generation-model digest. Versioned prompt files are pinned into each request with their content hash; decoding uses JSON mode, temperature 0, seed 42, an 8,192-token context and a 1,400-token output limit. `phase2_rag_steps` links every distinct child job to its parent and stage, including failed/corrected drafts, so usage can be counted without double-counting shared jobs.

An optional `idempotencyKey` deduplicates client retries within the submitting session. Reusing it with different input is rejected. A new key or omitted key creates a fresh workflow, which may still reuse model work. Results are readable by the submitting session or an admin; another viewer session gets 404.

## Citations, refusal and freshness

The answer prompt can use only retrieved evidence. It returns claims with evidence IDs and exact supporting quotes, or an explicit refusal. Server validation rejects unknown IDs, fabricated/nonmatching quotes, malformed schemas, uncited claims, caller/model-supplied URLs, and uncited answer fields. URLs and document provenance are always constructed from the retrieved rows. Citations contain short quotes plus Unicode code-point offsets into the chunk; these offsets are distinct from Step 4's UTF-16 source-block offsets.

A separate queued support check verifies that each claim is entailed by its cited context and that the answer covers the requested question, including requested sites. Structural or semantic validation failure triggers one regeneration attempt; persistent failure returns the fixed refusal text with empty claims and citations. No invalid partial draft is returned. Provider/processing failures remain failures, rather than being misrepresented as evidence-based refusals.

The selected corpus's page versions, hashes, removal flags and index readiness form a snapshot signature. Workers check it at each stage, and polling rechecks it in a repeatable-read transaction. Changed or removed sources invalidate both in-flight and previously completed results: clients receive `stale` and `result: null`, with instructions to resubmit. This deliberately invalidates an answer even when an unrelated page in the selected site scope changed.

Structural quote validation is deterministic. Semantic support checking uses the same local model as generation, so it is an additional check, not proof of factual correctness. Retrieval can miss relevant evidence, and a refusal means the retrieved evidence was insufficient. The observed RRF results include some irrelevant generic documentation snippets; tuning and full Recall@5/answer-quality measurement remain Step 9 work.

## API examples

All routes require login. Both viewers and admins can ask questions and search; existing admin-only crawl/model-management actions remain protected. With a token returned by `/login`:

```powershell
$headers = @{ Authorization = "Bearer $token" }
$job = Invoke-RestMethod http://localhost:3000/ask -Method Post -Headers $headers -ContentType application/json -Body '{"question":"Compare the abctools versions reported by the stored CRAN and rdrr pages. Do they agree?","mode":"rag","sites":["cran","rdrr"]}'
Invoke-RestMethod ("http://localhost:3000" + $job.statusUrl) -Headers $headers

$search = Invoke-RestMethod 'http://localhost:3000/search/hybrid?q=abctools%20version&site=cran&limit=5' -Headers $headers
Invoke-RestMethod ("http://localhost:3000" + $search.statusUrl) -Headers $headers
```

Submissions return 202. Poll `/rag/requests/{id}` until completion. A successful answer includes `answer`, `refused`, `claims`, `citations`, and `retrieval`; a successful search includes `retrieval` only. The answer text is assembled from validated claims and citation markers such as `[C1.1]`. Render source text as text, not HTML. `mode: graph` is explicitly rejected until GraphRAG is implemented. The full input/state contract is in `docs/openapi.json`.

## Verification and reproduction

The pre-Step-5 database backup is `artifacts/step5/before.dump` (local, ignored by Git). Migration `007_hybrid_rag.sql` adds workflow/step tables and a simple-text chunk index without rewriting documents, embeddings, or graph facts. A restore-based comparison confirmed all 1,396 page rows, 1,924 historical versions, 3,255 raw fetches, 12,690 chunks/embedding links and 6,713 existing embeddings unchanged; seven question embeddings were added for the demonstration. `scripts/verify-phase2-rag-preservation.ts` reproduces this comparison against the backup restored into `phase2_step5_before`.

```powershell
docker compose build
docker compose run --rm --no-deps api ./node_modules/.bin/tsx scripts/migrate.ts
docker compose -f docker-compose.yml -f docker-compose.gpu.yml up -d --no-deps --scale worker=2 api worker
docker compose exec -T api sh scripts/boot.sh ./node_modules/.bin/tsx scripts/demo-phase2-rag.ts
docker compose exec -T api sh scripts/boot.sh ./node_modules/.bin/tsx scripts/report-phase2-rag.ts
```

The demonstration submits question text and the question's explicit site filter through the API, without gold context. It verifies citations against current stored chunks. `RAG_DEMO_CONFIG` selects an explicit configuration; `RAG_DEMO_OUTPUT` selects a separate output file for a comparison run. All seven selected examples passed: abctools 1.1.8 on CRAN; the CRAN/rdrr discrepancy (1.1.8 versus 1.1.7); GPL-3 for AATtools on CRAN and METACRAN; and refusals for all four reviewed unsupported questions. These are agent-reviewed examples, not the full Step 9 evaluation or an independent accuracy estimate. Results and usage appear in `phase2-step5-live-verification.json`. Local API charges were zero; cold model startup adds latency and the API remains asynchronous throughout.

`scripts/verify-phase2-rag.ts` runs the real API and two workers against a fresh isolated `phase2_step5_check` database and fake provider. It verifies no inference during submission, viewer/admin boundaries, owner isolation, deduplication, cache reuse, site/config filtering, vector-only retrieval, listing/removal exclusion, citation regeneration, quote and semantic rejection, refusals, retries, terminal failure/recovery, indexing-pending state, version changes during generation, and stale-result withholding. CI runs this without downloading model weights. All 26 TypeScript and 13 Python tests passed, as did type checking, lint, the isolated pipeline, and the Step 4 indexing regression. A real-model run also answered the single-fact example correctly using the alternate broad configuration. [Verification summary](phase2-step5-verification.json) records these checks. Unit tests cover RRF, input validation, malformed output, exact quotes and Unicode offsets. Existing indexing, provider and Phase 1 tests remain in place.
