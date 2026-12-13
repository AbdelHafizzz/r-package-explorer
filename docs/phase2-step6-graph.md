# Step 6: graph extraction, resolution and updates

Implemented on `phase2/step-06-graph-extraction`, from Step 5 merge `20051cd`. This implements graph construction; GraphRAG traversal/answers remain Step 7 and graph API/UI remain Step 8.

## Workflow and storage

Migrations 008 and 009 extend the existing PostgreSQL graph tables with versioned configurations, per-chunk extraction state, rejection records, merge records and current-only node/edge/alias views. No additional database service is required.

The administrative registration script pins ontology, selector and resolution versions, prompt text, generation settings, model name/digest, index configuration and optional page scope. Registration resolves the model digest outside the API. Workers discover current chunks and submit extraction through the existing queued `answer` model primitive. The provisional `extract_chunk` diagnostic primitive from Step 3 still returns unvalidated output and never writes graph facts.

At most four graph model requests are in flight. Model work runs outside the graph writer transaction, using existing retries, dead letters, usage accounting and request deduplication. Exact content, selector fields, package context, model/digest, prompt, decoding settings and index configuration identify reusable model work. Scope and identity-resolution changes do not themselves change inference inputs. Repeated delivery cannot duplicate persisted evidence.

States are `queued`, `generating`, `ready`, `rejected` and `failed`. Rejected model output is recorded with its reason and output hash; the original response remains in its model request. Valid selector facts survive rejection of the model portion. Provider failures remain visible failures. Setting a failed graph state back to `queued` retries its failed child through the existing queue. Rejected cached output requires a corrected extraction configuration to change the result.

## Extraction and resolution

Selector extraction reuses verified package identity, software version, full license expression, Depends/Imports/Suggests, explicit author roles and maintainer fields. Values must appear in the current chunk. Lists split outside parentheses/role brackets. `R` remains a runtime observation, never a package dependency. Person labels that look like organizations are conservatively skipped.

The versioned model prompt extracts explicit topic and function facts only. Existing selector fields are supplied and must not be rediscovered. Validation enforces schema/limits, allowed properties/endpoints, literal names/quotes and code-point evidence offsets. Function evidence must contain an explicit function description or function-entry form. This establishes structure and provenance, not proof of semantic entailment.

Application code assigns canonical keys. Package case/dots, exact software versions, package-qualified function symbols and complete license expressions are preserved. ABC can unify with approximate Bayesian computation only where the quoted text supplies that expansion. Original labels remain evidence-backed aliases.

People use checksum-validated explicit ORCID first, otherwise explicit contact email plus compatible full name, otherwise exact normalized name within package/role scope. Email normalization is confined to maintainer contact fields: domain case folds and local-part case remains intact. ORCID/name conflicts are isolated. Same-name people across unrelated packages, reordered names and initials do not automatically merge. A valid checksum does not independently verify identifier ownership.

Every fact links to a chunk, version, hash, URL/site, exact quote/offsets, extraction method and configuration. Chunk source locators retain block/row context. Runtime and observed-release metadata remain in evidence observations. Source-specific release disagreements coexist; no global latest version is inferred.

## Updates and concurrency

Graph retrieval must use `phase2_current_graph_evidence`, `phase2_current_graph_nodes`, `phase2_current_graph_edges` and `phase2_current_graph_aliases`. Evidence disappears immediately when its document changes, is removed, becomes unindexed, or its configuration is inactive. Worker dispatch subsequently deletes obsolete evidence/aliases, unsupported edges and unreferenced nodes. Independent current support preserves a fact.

A short advisory transaction lock serializes graph commits/cleanup across workers. A shared page lock rechecks the current version before facts commit. New chunks are discovered after re-indexing. Restoring an unchanged page reuses cached model output while reconstructing evidence. Merge records retain snapshots of both mentions, sources/versions, rule and surviving ID even if an update later removes that node.

## Measured verification

The live sample covers four packages (`AATtools`, `abc`, `abctools`, `abind`), twelve pages across three sites, and 68 compact chunks. It produced 53 nodes, 53 edges, 346 evidence records and 235 aliases. Fifty-five chunks passed model validation; thirteen had rejected model output while retaining valid selector facts. No chunks remained pending or failed. Every persisted evidence span matched its chunk.

The final configuration referenced 68 successful generation calls, 26,098 input tokens and 2,469 output tokens, with zero local API charges. Hardware/electricity and earlier development calls are excluded. [Live evidence](phase2-step6-live-verification.json) includes the graph, configuration, rejection counts and merge candidates. [The 20-merge audit](../graph/merge-audit.md) records selected checks and limitations. This sample is not full-corpus indexing or Step 9 accuracy evaluation.

All 34 TypeScript tests and 13 Python tests passed, along with type checking and lint. The two-worker isolated pipeline verified queued work, retry/failure recovery, rejection, duplicate delivery, cache reuse, original aliases, changed-version exclusion, removal/pruning, independent support and restoration. The Step 5 pipeline is also checked as a regression. CI runs graph lifecycle verification without model weights.

The pre-migration backup is `artifacts/step6/before.dump` (ignored by Git). A restored comparison preserved all 1,396 pages, 1,924 versions, 3,255 fetches, 12,690 chunks and embedding links, both index configurations and all 6,720 embedding-cache rows. [Verification summary](phase2-step6-verification.json) records the checks.

## Reproduction

```powershell
docker compose build
docker compose run --rm --no-deps worker ./node_modules/.bin/tsx scripts/migrate.ts
docker compose -f docker-compose.yml -f docker-compose.gpu.yml up -d --no-deps --scale worker=2 api worker
docker compose exec -T api sh scripts/boot.sh ./node_modules/.bin/tsx scripts/extract-phase2-graph.ts abctools abind AATtools abc
docker compose exec -T api sh scripts/boot.sh ./node_modules/.bin/tsx scripts/report-phase2-graph.ts
```

Omit package arguments to register all indexed package pages, scheduling additional local inference. The checked-in evidence deliberately uses twelve pages. Expand the graph scope before full evaluation. Registering a new configuration replaces previous configurations for the same index/page scope; their evidence becomes unavailable immediately.

For a fresh isolated test, create `phase2_step6_check`, migrate with `POSTGRES_DB=phase2_step6_check`, then run `scripts/verify-phase2-graph.ts` with that override. Production database names are rejected. `scripts/export-phase2-graph.ts` writes live evidence under `artifacts/step6`. `scripts/verify-phase2-graph-preservation.ts` compares against the backup restored as `phase2_step6_before`.

## Quality limitations

Rejecting an entire invalid model draft can also lose valid facts in that draft. The sample rejected invented function labels, topic labels absent from quotes, non-exact quotations and oversized/malformed arrays. Selector facts remain usable. These are measured coverage limitations for evaluation, not silently accepted facts.

Exact person rules can leave a name-only author separate from the same person's identified maintainer mention. Organization detection and semantic judgments are conservative heuristics. The merge audit is agent review of a selected sample, not independent human certification. Full-corpus coverage, two-hop retrieval and answer accuracy remain later work.
