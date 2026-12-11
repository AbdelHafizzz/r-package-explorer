# Corpus preparation contract

Step 2 design; implementation is a prerequisite of Step 4 indexing, on that step's branch. No database mutation or paid model work is part of this document.

## Eligibility

Index only nonremoved current document versions on these exact hosts/paths:

| Site | Path pattern |
| --- | --- |
| CRAN (`cran.r-project.org`) | `/web/packages/<package>/index.html` |
| rdrr (`rdrr.io`) | `/cran/<package>/` |
| METACRAN (`r-pkg.org`) | `/pkg/<package>` |

`<package>` matches `[A-Za-z][A-Za-z0-9.]*`; preserve case. Reject credentials, query strings, local fixtures, listing pages, external domains, and downloads. This leaves 860 package pages in the Step 2 snapshot: 179 CRAN, 170 rdrr, 511 METACRAN. Exclude all 10 rdrr `/find/` documents from embeddings, graph extraction, and evaluation retrieval. Keep them and their raw HTML in Phase 1 storage; discovery still needs them. Future crawl persistence can tighten `productPath` independently of crawl scope.

## METACRAN backfill

The current parser can recover selector fields from all 511 saved pages. Re-extract locally; do not recrawl public sites merely to repair metadata.

1. Provide a dry-run report and database backup before the write run. Select eligible pages with the current version and original `raw_id`; use that fetch's HTML rather than unrelated newer/failed fetches.
2. Run the checkout's versioned deterministic extractor. Validate title, blocks, package identity, field types, links, and supporting text. Quarantine invalid outputs and retain the failure reason. A zero-exception result alone is not semantic validation.
3. In one transaction per page, lock the page and compare the originally selected version/hash. If a crawl changed it meanwhile, re-read/requeue rather than overwrite it.
4. Compute the standard `contentHash` from the same payload representation/order as `src/document.ts`. Do not use a new Python serialization hash as the application content hash.
5. If unchanged, do nothing. If changed, append `versions.version + 1` referencing the original raw fetch, then update `pages.version`, `hash`, `search_text`, and `search_vector`. Preserve URL, raw fetch identity, HTTP validators, and crawl timestamps; record the re-extraction time separately.
6. Record extractor version/hash, old/new version and hash, reason `metadata_backfill`, run ID, and outcome in a repair audit log. Do not overwrite historical rows or fabricate a new network fetch.
7. Commit the version and indexing-outbox event atomically once indexing exists. Enqueue only the changed page. Repeating the same backfill must create zero new versions/jobs/model calls.
8. Confirm raw HTML is unchanged, all expected current versions exist, no unrelated pages changed, and old versions remain readable. Hand-check representative rows against raw HTML, including dependency constraints, people, Unicode names, and complex license expressions.

Before indexing, complete and verify this backfill. The required implementation must include idempotency and concurrent-version checks; acceptance is not satisfied by editing the JSON export alone.

## Field normalization and boilerplate

Map `author`/`authors` into a common author-mention input while preserving the original value and source locator. Keep missing values missing. Do not cast `R` runtime constraints to package dependencies or Suggests to required imports. Normalize identifiers using `graph/ontology.md`.

Retain headings, purpose paragraphs, package metadata tables, intact table rows, function descriptions, and code blocks. Remove recognized site-navigation/footer/embed-widget blocks only in the derived chunking input. Examples include `R links`, `R homepage`, `METACRAN stuff`, and `REMOVE THIS Copy to clipboard`. Use site/section-aware rules, not broad keyword deletion that could remove package instructions. Preserve original block indexes and raw evidence so citations still point back to stored text. Inspect before/after samples as part of Step 4's chunking comparison.

## Frozen evaluation versus repaired current data

The initial evaluation manifest pins 860 eligible document IDs, URLs, current versions, and hashes from the December 11 snapshot. Its evidence quotes come from stored version-1 blocks, including METACRAN paragraphs; no expected answer depends on uncommitted repaired fields.

A backfill will legitimately change document versions/hashes. The validator must flag that drift. After the backfill, create an explicit new manifest revision, re-locate all evidence against the new current versions, recheck answers and corpus-wide listings/refusals, and document the revision. Never silently rewrite gold answers to match model output. Run both chunking configurations and both retrieval modes on the same post-backfill revision.

The pre-backfill set remains a reviewed design baseline, not a claim that future current-version retrieval should return obsolete chunks. Old evidence is for reproducibility only. No evaluation source URL may be introduced as a retrieval hint or filter except the user-visible site filter in its question.
