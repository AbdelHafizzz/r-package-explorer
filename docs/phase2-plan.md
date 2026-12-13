# Phase 2 implementation plan: RAG and GraphRAG

Status: Track 1 confirmed. Steps 1-7 are accepted and merged into `main` (Step 7: `e000d1f`). Step 8 is implemented and verified; the user authorized finalization and merge on December 13, 2026. The graph currently covers twelve sampled pages. Steps 9-10 have not started.

Assignment: *Distributed Web Scraper - Phase 2: RAG and GraphRAG*, dated November 22, 2026.

## Objective and confirmed track

Extend the existing R Package Explorer to answer natural-language questions from its crawled documents, with citations to exact source URLs and supporting snippets.

**Confirmed: Track 1 - GraphRAG**, which supports the full 100-point base score. Track 2 replaces graph functionality with structured extraction and an entity browser, with a maximum base score of 85. Track 2 remains a fallback only if the user later changes the scope.

Preserve Phase 1 endpoints, views, authentication, and roles. Reuse the existing TypeScript application, React dashboard, PostgreSQL database, and pg-boss workers.

## Branch and acceptance workflow

Each numbered implementation step gets its own branch, created from the latest accepted `main`, for example `phase2/step-01-audit` and `phase2/step-02-ontology-eval`.

1. Inspect the working tree and preserve unrelated work before creating the step branch.
2. Implement that step and run checks appropriate to its acceptance criteria.
3. Present the changes, verification results, and remaining limitations for user review.
4. Wait for the user's acceptance of the completed step before merging it into `main`.
5. Merge the accepted branch into `main`, retaining a visible step boundary in Git history, and record the completion and evidence in this plan.
6. Create the next step's branch from the updated `main`.

Do not combine multiple numbered steps into one implementation branch or merge an unaccepted step. Repository pushes and hosted pull requests depend on the configured remote and the user's publishing instructions.

## Requirements that shape the implementation

- All embedding and LLM calls run as queued worker jobs, never inside an API request. This includes question embeddings, extraction, answer generation, and any model-based query interpretation.
- Reuse retries, backoff, and dead-letter handling.
- Cache model work by content hash and relevant configuration: model, prompt/schema version, and chunking configuration. Unchanged content under the same configuration must not trigger duplicate embedding or extraction calls.
- Preserve provenance from answers and graph facts back to chunks, document versions, source URLs, and supporting text.
- Re-index only changed pages, and exclude old document versions from retrieval.
- Define the ontology before implementation and ground evaluation questions in the actual corpus.
- Report measured results and indexing cost; do not assume GraphRAG will outperform hybrid RAG.

## Step 1 - Audit Phase 1 and confirm scope

Result: [Step 1 readiness audit](phase2-step1-audit.md), with [live corpus evidence](phase2-audit-data.json). Track 1 is feasible; metadata backfill and corpus eligibility rules must be implemented before indexing. Accepted by the user and merged into `main` on December 11, 2026.

### Work

- Verify the running stack and existing checks.
- Inspect actual public documents from CRAN, rdrr.io, and METACRAN, rather than relying on README counts.
- Verify structured blocks, tables, headings, source URLs, document versions, keyword search, and worker failure handling.
- Check that the dataset supports cross-site answers and genuine two-hop relationships.
- Identify any blocking Phase 1 gaps, especially loss of heading structure or insufficient relationship evidence.
- Confirm the track and declare it in the README by the assignment's end-of-week-1 deadline.

### Acceptance criteria

- Verified dataset inventory and representative documents.
- Concrete examples of supported multi-source and multi-hop questions.
- Blocking Phase 1 fixes identified and recorded for the report.

## Step 2 - Define ontology and evaluation set

Result: [Step 2 review](phase2-step2-review.md), [ontology](../graph/ontology.md), and [30-question review](../eval/question-review.md). Six node types and eight edge types are defined; all 30 questions and 49 evidence excerpts passed live-corpus validation against 860 eligible package pages. Accepted and merged into `main`; Step 4 implements corpus preparation and explicitly revises the evaluation snapshot.

### Work

- Create `graph/ontology.md` before coding graph extraction.
- Define 4-8 node types, their properties, and identity rules.
- Define 5-10 relationship types with allowed source and target types.
- Candidate entities include Package, Function, Release, Person, and Topic. Final types and relationships depend on observed source evidence.
- Define cross-site package identity, aliases, release identity, and conservative person matching. Do not merge people solely because their names look similar.
- Create `eval/questions.json` with expected answers and supporting source URLs.
- Verify every question against stored pages and pin the evaluated corpus/version snapshot.
- Incorporate Step 1 findings: design a version-preserving METACRAN metadata backfill, exclude rdrr listing pages from the index, distinguish source-specific software releases from crawl versions, and normalize selector field names. Complete the backfill before indexing and check any repaired data used for evaluation truth.

| Category | Required questions |
| --- | ---: |
| Single fact | 10 |
| Multi-source | 6 |
| Multi-hop | 8 |
| Listing | 2 |
| Unanswerable | 4 |
| Total | 30 |

### Acceptance criteria

- Fixed ontology with explicit identity and relationship rules.
- All 30 questions checked against the corpus; unanswerable questions confirmed unsupported by that corpus.
- Multi-hop questions require following facts across pages, rather than merely reading a longer passage.

## Step 3 - Add model infrastructure and storage

Result: [Step 3 infrastructure and verification](phase2-model-infrastructure.md), with [measured model comparison](phase2-model-trial.json). Local model selection, queued indexing preparation/embedding/extraction/generation primitives, persistent embedding cache, versioned chunk/index/graph schema, attempt/usage tracking, and authenticated asynchronous submission/polling are implemented. PostgreSQL 17 plus pgvector passed restore/migration verification; all Phase 1 data fingerprints match. Real queued GPU inference, retry/deduplication, and API checks passed. Indexing preparation deliberately leaves state pending until Step 4 chunking; extraction/generation outputs remain unvalidated until their later application steps. Step 3 was accepted by the user on December 12, 2026, with commit, push, PR, and merge into `main` authorized.

### Work

- Introduce one replaceable provider interface for embedding and LLM operations.
- Select models through a small quality/cost trial; document one alternative for each and record model identifiers.
- Propose PostgreSQL plus pgvector for embeddings, subject to compatibility verification; justify it against another vector store.
- Add migrations for chunks, embeddings, indexing state, asynchronous requests, model-call usage, and graph tables.
- Add queued indexing, extraction, retrieval preparation, and answer-generation jobs using existing worker conventions.
- Track attempts, successful calls, token usage, cache hits, and costs. Report actual charges where available and label estimates.
- Design asynchronous API contracts: requests enqueue work, return a job/request identifier, and expose progress and results through polling. Preserve the assignment's required endpoints and document the additional status endpoint.
- Ensure uncached question embeddings for hybrid search also run in workers.

### Acceptance criteria

- No request handler performs embedding or LLM calls directly.
- Worker retries and duplicate delivery do not create duplicate persisted results.
- Model configuration is swappable and secrets are excluded from source control and logs.
- Existing database data survives migrations.

## Step 4 - Implement version-aware chunking and indexing

Result: [Step 4 implementation and reproduction](phase2-step4-indexing.md). Version-preserving metadata repair, two deterministic chunking configurations, queued embeddings, transactional indexing outbox, failure/recovery state, and immediate stale/removed-chunk exclusion are implemented. All 511 METACRAN pages were repaired; the repeat produced zero new versions. The evaluation snapshot is explicitly rebased to `phase2-2026-12-12-v2`. Accepted by the user and merged into `main` on December 12, 2026 through [PR #2](https://github.com/AbdelHafizzz/r-package-explorer/pull/2), merge commit `7d3b821`. Both GitHub CI runs passed; [verification evidence](phase2-step4-verification.json) records the live corpus and lifecycle checks.

### Work

- Implement and verify the accepted [corpus preparation contract](phase2-corpus-preparation.md), including version-preserving METACRAN backfill and exclusion of discovery listings. Explicitly rebase the evaluation snapshot after backfill before comparing retrieval settings.
- Chunk by headings and structured blocks, using sentence-aware splitting/overlap where needed.
- Never split a table mid-row.
- Preserve document ID, version, source URL, heading path, content hash, and configuration on each chunk.
- Implement two chunking settings for comparison; choose their exact sizes after inspecting document lengths.
- Embed chunks through queued jobs and cache reusable results.
- Trigger indexing when a new document version is saved.
- Exclude outdated chunks as soon as a new version becomes current; expose indexing-pending state rather than serve obsolete content as current.
- Handle removed pages and failures during indexing explicitly.

### Acceptance criteria

- Only a changed page is re-chunked and re-indexed.
- Re-running an unchanged index uses cached model results.
- Old versions and removed pages do not appear in current retrieval.
- Both chunking configurations can be evaluated reproducibly.

## Step 5 - Build baseline hybrid RAG

Result: [Step 5 backend and reproduction](phase2-step5-rag.md). Asynchronous hybrid search and question answering combine keyword/vector ranks with RRF, share consistent site/configuration filters, validate claim-level citations and supporting text, regenerate or refuse invalid drafts, and withhold stale results after corpus updates. The required `/search/hybrid` and `/ask` backend foundations are implemented here to verify the end-to-end flow; the Ask UI and graph endpoints remain later steps. All checks and seven live examples passed again on December 13, 2026. The user authorized completion, publishing, and progression to Step 6.

### Work

- Combine the existing keyword search with vector retrieval using reciprocal rank fusion.
- Map keyword results to source chunks and return useful scores and provenance.
- Support site filtering consistently across both retrieval methods.
- Generate answers using only retrieved chunks.
- Return claim-level citations with source URLs and short supporting snippets.
- Validate citation IDs against the retrieved evidence; remove invalid citations and regenerate or refuse when claims lack support.
- Refuse when retrieved sources do not contain the answer.
- Demonstrate answers requiring evidence from two different sites.

### Acceptance criteria

- A complete asynchronous question-to-cited-answer flow works.
- Citation URLs and snippets resolve to retrieved evidence.
- Unsupported questions receive an explicit refusal.
- Baseline RAG can be evaluated independently of graph extraction.

## Step 6 - Build graph extraction, resolution, and updates

Result: [Step 6 implementation and reproduction](phase2-step6-graph.md), [verification](phase2-step6-verification.json), [live graph evidence](phase2-step6-live-verification.json), and [20-merge audit](../graph/merge-audit.md). Two-worker lifecycle tests and the Step 5 regression passed. Current-only evidence views, stale-fact pruning, independent support preservation, queued/cached inference, conservative resolution and rejection logging are implemented. The twelve-page live sample has 53 nodes and 53 edges; thirteen rejected model drafts retain valid selector facts. All existing crawl/index/embedding rows passed backup comparison. Accepted and merged into `main` on December 13, 2026 (`899cb38`).

### Work

- Add ordinary PostgreSQL tables for nodes, edges, aliases, and evidence.
- Extract ontology-constrained JSON per chunk through queued jobs.
- Validate node types, edge types, properties, allowed endpoints, and supporting spans; reject and log invalid output.
- Reuse fields already extracted by Phase 1 selectors.
- Attach provenance to every node and edge: chunk, document version, URL, and supporting text.
- Normalize identities using the ontology rules while retaining original names as aliases.
- Hand-check 20 merges and record correctness and representative mistakes.
- On updates, invalidate old evidence and re-extract current content.
- Delete edges with no remaining current evidence while preserving facts still supported by other pages.

### Acceptance criteria

- No free-form relationship names enter the graph.
- Every retrievable graph fact has current supporting evidence.
- Merge audit results are recorded.
- Document updates remove obsolete facts without deleting independently supported facts.

## Step 7 - Implement GraphRAG retrieval

Result: [GraphRAG implementation](phase2-step7-graphrag.md) and [live two-hop evidence](phase2-step7-live-verification.json). Queued graph/hybrid retrieval shares the citation/refusal contract, bounds recursive traversal, detects cycles, filters current site-scoped evidence and invalidates stale graph results. The user authorized completion and merge before Step 8.

### Work

- Resolve entities mentioned in the question through canonical names and aliases, with model assistance only through queued jobs if needed.
- Traverse relevant relationships for at least two hops using PostgreSQL `WITH RECURSIVE` queries.
- Apply cycle detection, depth limits, result-size limits, and site/evidence filters.
- Combine graph facts, supporting chunks, and vector retrieval results.
- Generate cited answers from the combined evidence.
- Return the subgraph used alongside the answer.

### Acceptance criteria

- At least one verified question follows a genuine two-hop chain across pages.
- Returned graph edges can be inspected back to source evidence.
- Traversal terminates safely on cyclic package dependencies.
- RAG and GraphRAG share the same answer/citation contract for comparison.

## Step 8 - Extend API and UI

Result: [API and UI implementation](phase2-step8-api-ui.md) and [live browser verification](phase2-step8-verification.json). Ask supports RAG/GraphRAG, progress, numbered citations and answer subgraphs. Graph search and bounded neighborhoods expose current edge evidence and coverage. Authentication, viewer/admin boundaries, mobile layout and failure/refusal/stale states passed live Chromium checks. Build, lint, type checking, all 49 unit tests and the isolated two-worker graph/API lifecycle regression passed. Finalization and merge were authorized on December 13, 2026.

| Endpoint | Purpose |
| --- | --- |
| `GET /search/hybrid?q=` | Hybrid retrieval with scores and site filtering |
| `POST /ask` | Submit a question with `mode: rag` or `mode: graph` |
| `GET /graph/nodes/:id/neighbors?depth=` | Return a bounded graph neighborhood |
| `GET /rag/requests/:id` | Poll queued retrieval/answer work and obtain completed results |

### Work

- Update API documentation with asynchronous response behavior and error states.
- Add an Ask page with a question box, RAG/GraphRAG toggle, progress status, answers, and numbered source citations.
- Add graph-node search and an interactive neighborhood view.
- Show supporting URLs and text when an edge is selected.
- Preserve authentication, role enforcement, and all Phase 1 functionality.

### Acceptance criteria

- Users can ask a question, follow progress, and inspect every citation.
- Users can search a graph node and inspect its neighborhood and edge sources.
- Existing viewer/admin access boundaries remain enforced.

## Step 9 - Evaluate and address measured failures

### Work

- Implement an evaluation runner that submits all 30 questions through the API and waits for completion.
- Report per category: Recall@5, answer correctness, and refusal behavior. Report the correct refusal rate explicitly for unanswerable questions.
- Follow the assignment's Recall@5 definition: whether an expected source URL appears in the top five results. Add all-required-source coverage as a separate diagnostic for multi-source questions if useful.
- Compare both chunking settings under otherwise consistent conditions.
- Compare hybrid RAG and GraphRAG on the same questions and corpus snapshot.
- If using an LLM judge, hand-check 10 answers and report agreement.
- Analyze three GraphRAG failures and explain any lack of improvement on multi-hop questions.
- Run focused checks for version updates, deleted evidence, duplicate delivery, cache reuse, retries, and citation validation.
- Record total indexing cost separately from evaluation/query cost.

### Acceptance criteria

- Reproducible evaluation outputs with per-category metrics.
- Chunking choice supported by results.
- GraphRAG comparison and failure analysis use observed results.
- A changed-page demonstration visibly updates the answer and its evidence.

## Step 10 - Package the submission

### Deliverables

- Updated repository and setup instructions.
- `eval/questions.json`, evaluation runner, and results.
- `graph/ontology.md` and the 20-merge audit.
- Versioned prompt templates in the repository.
- Database dump with restoration instructions.
- Updated report including architecture and URL-to-cited-answer sequence diagrams, chunking comparison, model choices and alternatives, vector-store justification, indexing cost, ontology, merge audit, evaluation results, and three failure analyses.
- Video link for a demonstration of at most 10 minutes.

### Video checklist

- Single-fact question with working citations.
- Multi-source question citing both sites.
- Multi-hop question and supporting graph evidence.
- Correct refusal of an unanswerable question.
- Changed page updating the answer.
- Graph view with inspectable sources.
- Evaluation results.

## Milestones and implementation order

| Milestone | Steps | Reviewable result |
| --- | --- | --- |
| M1: Scope and evidence | 1-2 | Verified corpus, proposed ontology, 30 checked questions |
| M2: Working baseline | 3-5 | Version-aware hybrid RAG with queued model work and citations |
| M3: Graph reasoning | 6-7 | Provenance-backed graph and genuine multi-hop answers |
| M4: User workflow | 8 | Ask page, mode toggle, graph exploration |
| M5: Measured submission | 9-10 | Evaluation, report, database dump, demonstration |

The first functional implementation milestone is a cited hybrid-RAG answer over existing data. Define the ontology and evaluation questions first so that indexing and retrieval are built around real evidence and measurable requirements.

## Optional bonuses after core acceptance

- Reranking: up to 4 points; measure its effect against the baseline.
- Phase 1 hyperlink relationships as extra graph edges: up to 4 points for Track 1; distinguish hyperlinks from extracted semantic relationships and measure their retrieval effect.

## Decisions for review

1. Track 1 GraphRAG is confirmed; each implemented step requires user acceptance before merging into `main`.
2. Confirm the final ontology after the corpus audit.
3. Choose hosted or local models, spending constraints, and model configurations before paid indexing.
4. Finalize chunking settings and asynchronous API details during design.

If Track 2 is selected, retain the RAG and evaluation work, replace graph extraction/storage with 3-5 typed relational tables and provenance-aware deduplication, and replace graph traversal/view with filtered, sortable, paginated entity lists and related-record detail pages. The 20-merge audit and update handling still apply.
