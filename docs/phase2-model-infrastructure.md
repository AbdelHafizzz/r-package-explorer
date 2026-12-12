# Step 3: model, queue, and storage infrastructure

Branch: `phase2/step-03-model-infrastructure`. Implementation verified and accepted by the user on December 12, 2026; PR merge authorized. Application-level chunking, retrieval, citation validation, and graph resolution belong to Steps 4-7.

## Selected models and measured trial

The provider is local Ollama 0.40.22 on an NVIDIA RTX 4080 Laptop GPU (12 GiB VRAM). The default embedding model is `nomic-embed-text` (768 dimensions); generation now defaults to `qwen2.5:7b`. `mxbai-embed-large` (1024 dimensions) and `gemma3:4b` are installed comparison alternatives. All four downloads completed, and real GPU inference was verified.

[Raw trial results](phase2-model-trial.json) include installed model digests, every answer, token counts, latency, and scores. Reproduce with `scripts/model_trial.py` against the local Ollama endpoint. This is an offline model experiment, not an API inference route.

| Diagnostic | Nomic | Mixedbread |
| --- | ---: | ---: |
| Expected source among top 5, 10 questions | 10/10 | 10/10 |
| All required sources among top 5 | 9/10 | 9/10 |
| Dimensions | 768 | 1024 |
| Total elapsed time, including loading | 15.552 s | 2.062 s |

The retrieval diagnostic ranks reviewed gold excerpts, not the full 860-document corpus. It is biased toward known supporting evidence and is not final Recall@5. Timing mixes cold loading and inference, so it does not establish that Mixedbread is faster. Nomic is retained for its smaller downloaded footprint and vectors given the tied diagnostic coverage. The worker applies the [Nomic task prefixes](https://huggingface.co/nomic-ai/nomic-embed-text-v1.5) and the [Mixedbread query instruction](https://ollama.com/library/mxbai-embed-large). Callers supply raw text; query and document inputs have separate cache identities.

The generation trial supplies oracle evidence to both models for six answerable and two unanswerable questions, using temperature 0, seed 42, 4096 context, and a 350-token cap. Both returned valid JSON on 8/8 and correctly refused both evidence-free questions. Gemma used citation ID 0 on `ms01`; Qwen used valid IDs on all eight samples. Qwen is selected on that limited evidence, with Gemma as the smaller alternative.

Agent review of the saved answers found four adequate single-fact answers per model. Both gave incomplete multi-part answers on `ms01` (omitted the actual versions) and `mh01` (omitted the dependency chain and data description). Valid citation IDs do not prove completeness or entailment. This is not an independent human evaluation. Step 5 must enforce answer/citation completeness; Step 9 evaluates the full question set. Warm single-fact generation in this run was roughly 0.25-0.47 seconds; first calls took 19-25 seconds including loading. These small samples are not throughput guarantees.

Local API charges are zero; hardware and electricity are excluded. Token counts and measured time are recorded. Total corpus indexing cost/time remains unmeasured until chunking exists.

## Storage and compatibility

The Compose database image is pinned to `pgvector/pgvector:1.0.0-pg17`. PostgreSQL 17.12 and the vector extension were verified after restoring a backup into an isolated database, then the same migration was applied to the existing volume. The [pgvector documentation](https://github.com/pgvector/pgvector) describes its exact and approximate search capabilities.

PostgreSQL plus pgvector keeps document versions, vectors, graph evidence, and queue state within one transactional database. A separate vector service such as Qdrant would add a second persistence/backup system and require coordinating document invalidation across stores. That tradeoff is not warranted for this initial corpus. Start with exact cosine search filtered to one model and dimension, preserving a correctness baseline. Add a dimension-specific HNSW index only after measuring the actual chunk count and retrieval workload; no unmeasured ANN index is claimed here.

Migration `005_phase2_storage.sql` adds:

- Versioned indexing state and chunks, with composite foreign keys tying document ID, version, and hash together; heading paths and source locators retain provenance.
- A model registry keyed by provider, model, actual digest, and preprocessing version; variable-dimension vectors constrained to the registered dimension and nonzero norm.
- Persistent embedding cache entries and chunk-to-embedding links. Different request identities can share one embedding computation.
- Six-type graph nodes, eight-type graph edges with endpoint constraints, exact supporting spans, evidence, and aliases. Ontology property/identity validation is deliberately required before Step 6 ingestion.
- Current-chunk and current-graph-evidence views that immediately exclude removed pages, superseded versions, and indexes not marked ready.
- Attempt records and cache-hit counters on durable requests.

Existing data was preserved: before/after fingerprints match for **1,396 pages, 1,413 document versions, and 3,255 raw fetches**. The backup is `artifacts/step3/before-storage.dump`; fingerprint files are in the same ignored directory. The backup was successfully restored into the isolated verification database. No corpus repair or bulk indexing was performed.

## Queue and API contract

`POST /phase2/requests` is an admin-only infrastructure endpoint. It validates and durably enqueues work and returns HTTP 202 with `id`, `status`, `statusUrl`, and `deduplicated`. `GET /phase2/requests/:id` is available to authenticated admin/viewer roles and returns status, result, attempts, cache hits, timestamps, and errors without exposing the input payload. See [OpenAPI](openapi.json).

| Kind | Input | Completed infrastructure operation |
| --- | --- | --- |
| `index_page` | `pageId`, SHA-256 `configHash` | Captures the current version/hash, checks eligibility, and prepares pending indexing state. Result stage is `prepared_for_chunking` or `excluded`; this does not mean the document is indexed. |
| `embed_chunk` | raw `text`, optional current `chunkId` | Computes/reuses and persists a document vector; links it to the chunk when supplied. |
| `embed_query` | raw `text` | Computes/reuses and persists a query vector for retrieval preparation. |
| `extract_chunk` | current indexed `chunkId` | Generates candidate facts from the chunk; result is explicitly `unvalidated_extraction`. It never inserts unvalidated graph facts. |
| `answer` | nonempty role/content `messages` | Queued generation primitive; result is explicitly `unvalidated_generation`. The user-facing question-to-cited-answer flow is Step 5. |

Every submission also carries a caller `cacheIdentity` with its preprocessing/prompt/schema/input version. The server hashes canonical object representations of kind, payload, selected model configuration, and that identity. It also snapshots document version/hash for indexing. Change `MODEL_CONFIG_VERSION` whenever repulling a mutable model tag or changing prompts/preprocessing; model digests separately isolate persisted vector spaces. Identical failed submissions return the existing terminal request; a deliberately new identity starts a new request.

A session advisory lock serializes duplicate deliveries across workers. A second transaction lock serializes matching embedding cache misses. Results, vector/cache writes, usage, and successful attempt state commit atomically. Exponential retries and dead-letter handling persist terminal failures. Successful committed model calls record model, operation, input/output tokens, elapsed time, and zero local API cost. Attempts record failures; cache hits do not create fictitious billed calls. A crash after inference but before commit can require repeating inference; this is at-least-once execution with idempotent persistence, not an exactly-once external-call claim.

The application API never invokes embedding or generation directly. Offline model trials are developer experiments. Existing Phase 1 authentication, crawl queues, and pages remain available.

## Operation

```powershell
docker compose -f docker-compose.yml -f docker-compose.gpu.yml --profile local-model up -d --build --scale worker=2
docker compose exec ollama ollama list
docker compose exec ollama ollama ps
```

The GPU override connects API/workers to `http://ollama:11434`. The optional host backend remains `http://host.docker.internal:11434`. Model weights live in the persistent `ollama_models` volume. Defaults and limits are in `.env.example`; unsupported provider names fail closed. No hosted key or subscription is required.

For commands executed inside an existing application container, load secrets through the normal entrypoint, for example:

```powershell
docker compose exec -T api sh scripts/boot.sh ./node_modules/.bin/tsx scripts/verify-phase2-api.ts
```

The queue integration scripts must use an isolated restored database named `wholesale-step3-db-check`; do not run them alongside production model consumers. Create an unexposed temporary PostgreSQL 17/pgvector container on the Compose network, copy the backup into it, restore with `pg_restore --exit-on-error`, and apply the storage migration if the backup predates it. Use `POSTGRES_HOST=wholesale-step3-db-check` for test runners. The disposable verification database used for this run was removed afterward.

## Verification and boundary

- Type checking and lint passed; 15 JavaScript and 13 Python unit tests passed. [Machine-readable verification summary](phase2-step3-verification.json).
- `scripts/verify-phase2-storage.ts`: exact cosine distance, invalid vector dimensions, wrong version/hash references, invalid graph endpoints, fabricated spans, and immediate stale/removed evidence exclusion. Its synthetic transaction is rolled back.
- `scripts/verify-model-queue.ts`: eight simultaneous submissions, retry success on attempt two, three-attempt terminal failure, duplicate delivery, and committed usage. Run against an isolated database without other model consumers.
- `scripts/verify-real-model-queue.ts`: real queued index preparation, Nomic embedding/cache reuse, extraction, Qwen generation, and token/cost records on the restored test database.
- `scripts/verify-phase2-api.ts`: 401 without authentication, 403 for viewer submission, 400 for invalid payload, 202 submission, duplicate request reuse, viewer polling, real worker completion, and one usage record. Test requests/tokens are cleaned up.
- Live frozen-corpus validation, unchanged Phase 1 fingerprints, and two healthy workers after the migration.

Step 3 delivers the infrastructure needed by later steps. Corpus preparation and actual chunk generation are Step 4; retrieval fusion and validated answers are Step 5; ontology-constrained ingestion, resolution, and graph updates are Step 6. The user accepted Step 3 and authorized its PR merge on December 12, 2026.
