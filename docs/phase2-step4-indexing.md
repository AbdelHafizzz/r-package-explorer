# Step 4: version-aware chunking and indexing

Accepted and merged into `main` on December 12, 2026 through [PR #2](https://github.com/AbdelHafizzz/r-package-explorer/pull/2), merge commit `7d3b821`. Both GitHub CI runs passed. This step supplies indexed evidence for Step 5. It does not implement hybrid retrieval or answer generation.

## Corpus preparation and provenance

`scripts/prepare-phase2-corpus.ts` re-extracts each eligible METACRAN page from the raw fetch referenced by its current version. The dry run validates package identity, title, blocks, field types, supporting block text, and links. Apply requires a dry-run report from the same extractor and a PostgreSQL custom-format backup. Invalid output is quarantined in the report/audit; it cannot overwrite a document. Each page transaction locks and compares the selected version/hash, appends a version using the application's `contentHash`, updates search text, and records the extractor hash, original raw ID, old/new version/hash, outcome, and repair time. A concurrent change is reported for a fresh rerun.

The measured write run repaired **511 pages**. A second write run reported **511 unchanged, zero changed**. Restore-based comparison confirmed **1,413 historical versions**, **3,255 raw fetches**, all page crawl metadata, and **885 unrelated pages** unchanged. The original backup is `artifacts/step4/before.dump`; detailed dry/apply/repeat reports are in the same directory. These local artifacts are ignored by Git. Audit rows remain in `phase2_repair_audit`.

Representative inspections included abctools' GPL expression and dependency text, dplyr/ggplot2's `MIT + file LICENSE`, and Unicode author names such as Romain François, Kirill Müller, and Iñaki Ucar. Original source text is retained, including incomplete ORCID text present in the extracted source. Author/ authors inputs share a derived author-mention interface with original field locators; no person identity is inferred here. Dependency categories remain distinct and absent fields stay absent.

The evaluation revision is now `phase2-2026-12-12-v2`: 860 eligible pages, all 30 questions, and all 49 quotes validate against current repaired documents. Expected answers and quotes did not change. Re-extracted SelectBoost code added one refusal-search match: a numeric R `support` vector followed by a `$` component. Its review is recorded in `eval/rebase-v2-review.json`; it supplies no subscription price. The prior revision remains in Git history. The rebase script fails if a quote disappears or an unreviewed census/refusal result changes.

## Chunking configurations

Stored block JSON median/p95 lengths were approximately 1,978/3,023 characters for CRAN and 3,080/17,702 for METACRAN. These measurements informed two deterministic character-budget settings; retrieval quality will decide between them in Step 9.

| Setting | Target characters | Sentence overlap limit | Chunks | Oversized intact table rows |
| --- | ---: | ---: | ---: | ---: |
| compact | 1,600 | 200 | 6,724 | 3 |
| broad | 3,200 | 400 | 5,966 | 1 |

Headings define section boundaries and preserve their hierarchy, including skipped heading levels. Text splits at sentence boundaries, falling back to whitespace for long dependency lists. Large code blocks split at lines before whitespace. Table rows never split; an oversized row is flagged, with the observed maximum at 4,661 characters. The model provider disables silent truncation, so an unsupported input fails visibly.

Each chunk stores page ID, document version/hash, configuration hash, ordinal, content/hash, heading path, source URL, original block/row/item locators, and exact source spans. Source spans use JavaScript UTF-16 offsets within the addressed text (table rows are joined with ` | `). These differ from future graph evidence's PostgreSQL Unicode offsets. Configuration identity includes chunking settings/version, model configuration, and the installed embedding-model digest.

Derived inputs remove recognized METACRAN navigation sections (`R links`, `R documentation`, `CRAN links`, `METACRAN stuff`) and exact embed-widget text. Stored source blocks remain intact. Inspection artifacts preserve before/after examples. Ten rdrr discovery listings and all local fixtures remain in Phase 1 storage but produce no index chunks.

## Queue and update behavior

Migration `006_phase2_indexing.sql` installs a configuration registry, repair audit, current-status view, and transactional outbox. A page version/hash/removal change writes its indexing state and outbox event in the same transaction. Workers dispatch events with a unique lifecycle identity, so even a restored page with an unchanged version is processed correctly. Unchanged crawls produce no event. Registering/activating a configuration performs an initial scan; repeating activation schedules only pending/failed pages.

An `index_page` job chunks a pinned current version and atomically queues child `embed_chunk` jobs. An already-ready version returns immediately; recovery reuses persisted chunks. Jobs skipped during removal can resume if the same version is restored. Stale jobs return `superseded`. Each child uses the pinned model/digest and the persistent content/model cache. Matching text can reuse embeddings across pages and configurations. A changed installed model digest fails explicitly; register a new configuration to use new weights.

The parent request's `succeeded` status means chunking completed. Index state becomes `ready` only when every chunk has an embedding from the configured model/digest/preprocessing version. Parallel completions serialize on the index-state row. Batch workers finish all claimed jobs before reporting a failure; successfully committed siblings remain idempotent on redelivery. Attempts are counted monotonically across explicit recovery runs. Terminal failures populate index state with an error; a new parent indexing request can retry failed children using their existing cache.

`phase2_current_chunks` joins current page version/hash and ready state at query time. Updating/removing a page immediately hides its old chunks, even before outbox dispatch or replacement embeddings finish. Historical chunks remain for reproducibility. Retrieval must select one configuration hash; it must not mix the two experimental configurations.

Authenticated viewer endpoints:

- `GET /phase2/index-configs`: registered configurations and hashes.
- `GET /phase2/index-status?pageId=<id>`: current state and chunk count per active configuration.
- Existing admin `POST /phase2/requests` with `kind: index_page`, `payload: {pageId, configHash}`, and a caller `cacheIdentity`: explicitly submit/retry indexing. Use a new caller identity to rerun a completed/failed parent.

## Reproduction

Build/migrate using the existing Docker Compose setup. Before any repair writes, save a backup and copy it into the application container:

```powershell
docker compose exec -T db pg_dump -U apparel -d apparel_sourcing -Fc -f /tmp/step4-before.dump
docker cp wholesale-apparel-db-1:/tmp/step4-before.dump artifacts/step4/before.dump
docker cp artifacts/step4/before.dump wholesale-apparel-api-1:/tmp/step4-before.dump
docker compose exec -T api sh scripts/boot.sh ./node_modules/.bin/tsx scripts/prepare-phase2-corpus.ts
docker compose exec -T api sh scripts/boot.sh ./node_modules/.bin/tsx scripts/prepare-phase2-corpus.ts --apply --backup /tmp/step4-before.dump --dry-report artifacts/step4/backfill-dry.json
docker compose exec -T api sh scripts/boot.sh ./node_modules/.bin/tsx scripts/inspect-phase2-chunks.ts
docker cp wholesale-apparel-api-1:/app/artifacts/step4/. artifacts/step4/
```

The recorded v2 rebase has already been applied. For a future corpus change, choose a new explicit revision and review any new refusal-search hits before running `scripts/rebase-phase2-eval.py --export <export> --revision <new-revision>`. It never changes gold answers to match model output.

After preparation and evaluation review:

```powershell
docker compose exec -T api sh scripts/boot.sh ./node_modules/.bin/tsx scripts/index-phase2.ts --activate
docker compose exec -T api sh scripts/boot.sh ./node_modules/.bin/tsx scripts/verify-phase2-current-index.ts
docker compose exec -T api sh scripts/boot.sh ./node_modules/.bin/tsx scripts/verify-phase2-index-api.ts
```

`scripts/verify-phase2-indexing.ts` requires a fresh isolated database named `phase2_step4_check`, with migrations applied. It uses a synthetic provider and covers changed/unchanged pages, duplicate delivery, cache reuse, removal/restore, failure/recovery, listing exclusion, repair concurrency, quarantine, and rollback of repair/outbox writes. CI now runs this test without model weights. `scripts/verify-phase2-repair-preservation.ts` compares live storage against the pre-write backup restored into `phase2_step4_before`; it performs only reads.

Unit tests, type checking, lint, lifecycle tests, API checks, and full-corpus verification are recorded in `phase2-step4-verification.json` and `phase2-step4-eval-verification.json`. Full-corpus verification reproduced all 12,690 chunks exactly across both configurations. Their 12,690 embedding links reuse 6,713 unique embeddings (6,713 real calls, 1,970,231 reported input tokens). All 1,720 eligible page/configuration pairs are ready, and all 1,072 ineligible pairs are excluded. An unchanged rerun added zero calls. Real indexing uses local Ollama/Nomic; reported API charges are zero, excluding hardware/electricity. Retrieval metrics and answer quality remain later-step work.
