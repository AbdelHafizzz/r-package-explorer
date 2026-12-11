# Phase 2 Step 1: readiness audit

Date: December 11, 2026

Branch: `phase2/step-01-audit`

Status: accepted by the user and merged into `main` on December 11, 2026.

## Decision

Track 1 GraphRAG is feasible with the existing R-package corpus. Keep the theme focused on package purpose, dependencies, authors/maintainers, licenses, and source-specific releases. There is enough evidence for cross-site comparisons and two-hop dependency questions without changing the project theme.

The current corpus is suitable for ontology design, but it needs the preparation listed below before indexing. No public documents were rewritten during this audit. No public websites or model APIs were called.

## What was verified

The audit queried the live PostgreSQL database, inspected representative stored document bodies, and compared the findings with the saved Phase 1 export. The reproducible result is in [phase2-audit-data.json](phase2-audit-data.json). The script is [scripts/phase2_audit.py](../scripts/phase2_audit.py).

| Source | Stored active documents | Package pages | Listing pages | Current structured fields |
| --- | ---: | ---: | ---: | --- |
| CRAN | 179 | 179 | 0 | Package, version, author, maintainer, license; dependency fields where available |
| rdrr.io | 180 | 170 | 10 | Package, version, author, maintainer, license on all 170 package pages |
| METACRAN | 511 | 511 | 0 | Empty on all 511 existing records; recoverable from saved HTML |
| Total | 870 | 860 | 10 | See preparation requirements below |

- 627 distinct package names, identifying METACRAN packages from their `/pkg/` URLs for this audit.
- 142 packages occur on more than one site. Matching is exact and case-sensitive; this is not the final entity-resolution algorithm.
- 56 distinct two-hop Depends/Imports chains have evidence in stored fields and package pages for all three packages. This count is a feasibility result, not a count of independently verified evaluation questions.
- All 870 public documents have nonempty structured blocks and headings.
- All current document versions resolve correctly; all public current versions retain raw HTML.
- Public documents currently have one stored version each. Controlled local fixtures demonstrate version updates and removal.
- The database has migrations `001`, `002`, and `003`; the public corpus is separate from local fixture pages.

## Concrete questions supported by stored evidence

These examples refer to the stored crawl snapshot, not the present state of the public websites. Step 2 will verify and freeze the final 30-question set.

### Single fact

**What version of abctools does the stored CRAN page report?**

Answer: `1.1.8`.

Source: [CRAN abctools](https://cran.r-project.org/web/packages/abctools/index.html), document version 1, `Version` table row.

### Multi-source comparison

**Do the stored CRAN and rdrr pages report the same version of abctools?**

Answer: no. CRAN reports `1.1.8`; rdrr reports `1.1.7`.

Sources: [CRAN abctools](https://cran.r-project.org/web/packages/abctools/index.html) and [rdrr abctools](https://rdrr.io/cran/abctools/), each document version 1. Both versions were checked in the stored metadata and table blocks.

This is also a modeling requirement: merging package identities must not erase disagreement between sources or conflate a package release with a crawl document version.

### Multi-hop dependency

**Does the stored dependency evidence connect abctools to abc.data through abc?**

Verified chain: `abctools --Depends--> abc --Depends--> abc.data`.

Answer: yes. The chain is supported by the `Depends` fields on [CRAN abctools](https://cran.r-project.org/web/packages/abctools/index.html) and [CRAN abc](https://cran.r-project.org/web/packages/abc/index.html).

`abctools` also lists `abc.data` under Suggests. The ontology must distinguish required Depends/Imports relationships from optional Suggests; it must not treat all package links as equivalent dependencies.

### Additional multi-hop candidate

Verified chain: `actisensorlog --Imports--> actiread --Imports--> actibase`.

Sources: [CRAN actisensorlog](https://cran.r-project.org/web/packages/actisensorlog/index.html) and [CRAN actiread](https://cran.r-project.org/web/packages/actiread/index.html). The machine-readable audit retains both supporting field texts and document versions.

## Existing engineering foundations

| Area | Finding | Phase 2 implication |
| --- | --- | --- |
| Structured content | Ordered heading, paragraph, table, list, and code blocks are supported by the extractor | Derive heading paths during chunking; preserve full table rows |
| Versioning | Hash-based content comparison, immutable version rows, current-version pointer, removal flag | Use document ID plus version as provenance; avoid reading obsolete versions |
| Persistence | Raw HTML and rendered HTML are retained with fetch IDs | Metadata can be repaired offline without supplier traffic |
| Queue | pg-boss with two retries, exponential backoff, leases, heartbeat, and a dead-letter queue | Reuse the conventions for new model jobs; do not directly reuse crawl-specific payload handlers |
| Idempotency | Frontier locking and unique fetch job IDs | Repeated crawl delivery produces one durable result; model jobs need their own equivalent constraints |
| Search | PostgreSQL full-text index, site filter, and removed-page exclusion | Reuse keyword retrieval and map results to current chunks |
| Authentication | Session cookies/bearer tokens and server-side role checks | Preserve existing access controls when adding read-only question workflows |
| Links | Links are stored as JSON in version rows, not a separate normalized link table | Optional link-edge bonus needs an adapter; semantic relationships require supporting text |

## Preparation requirements and known limitations

| Priority | Finding | Required action and timing |
| --- | --- | --- |
| Before indexing | All 511 stored METACRAN records have empty `fields` | Add a version-preserving offline re-extraction/backfill before the first Phase 2 index. Reuse saved HTML, calculate new hashes, append changed versions, update keyword text, and preserve old provenance. Do not silently mutate existing version payloads. |
| Before indexing | rdrr discovery pages were saved as documents | Classify package pages and exclude the 10 `/find/` listings from the Phase 2 corpus. Keep discovery functional. Tighten future persistence separately from crawl discovery. |
| Before ontology acceptance | Package versions differ between sources | Model source/version-specific evidence; distinguish document version from software release and retain conflicting observations. |
| Before indexing | Blocks include repeated site navigation and embed-widget text | Filter known boilerplate during corpus preparation/chunking, preserving package/function evidence and metadata. Measure the effect in chunking review. |
| Before graph extraction | Field naming differs (`author` versus METACRAN `authors`) | Define one selector-field mapping before extracting graph identities. Preserve author roles and aliases. |
| Before Ask API implementation | Current API rejects all non-admin POST routes after login/logout | Authorize the new read-only Ask submission explicitly for viewers without broadening crawl/DLQ permissions. |
| Scope limitation | Crawl paths cover package summaries, not complete manuals or release histories | Do not assume deprecation/replacement facts or complete function documentation exist. Use function/release types only where source evidence supports them. |
| Coverage limitation | Dataset is a bounded crawl, with substantial alphabetical sampling and missing dependency pages | Phrase answers and listing questions as corpus-scoped; avoid claiming complete dependency closure across all of CRAN. |

The METACRAN preparation is a known data backfill task, not a missing parser implementation. The current checkout's extractor was run in memory against all 511 saved HTML pages with **zero exceptions**. It recovered package, version, authors, and license fields on all 511; Imports on 453 and Suggests on 417. This proves recoverability, not the semantic accuracy of every field. Step 2 should hand-check representative repaired records before using them as evaluation truth.

Step 1 identifies these prerequisites; it does not implement chunking, a backfill job, ontology, or model integration. Include the backfill and corpus eligibility rules in the next design step and finish them before indexing.

## Verification results

Fresh checks were run against the application's matching local image:

| Check | Result |
| --- | --- |
| TypeScript/Node unit tests | 8 passed |
| Python extractor tests | 5 passed |
| Type checking | Passed |
| Lint | 0 warnings, 0 errors |
| API and roles smoke test | Passed: static and JavaScript fixture crawls, keyword search, raw HTML, unauthenticated 401, viewer 403 on admin routes |
| Failure/retry test | Passed: timeout and permanent 503 reached DLQ after three attempts; admin redrive verified; Retry-After delay measured |
| Versioning | Passed: changed content creates a version; unchanged conditional crawl does not; removal is recorded |
| Worker recovery | Passed: one worker was stopped after committing; another retried with one durable fetch row; two-worker configuration restored |
| Saved-export audit | Passed; same inventory and dependency feasibility findings as live data |
| METACRAN re-extraction assessment | 511 saved pages parsed in memory, zero errors |

Fresh fixture evidence is saved under `artifacts/phase2/verification/`; its review snapshot is [phase2-verification.json](phase2-verification.json).

Docker was initially stopped, and old workers restarted without their database. Starting the database and bringing up the configured image restored the stack. A full rebuild was started, then canceled because it would redownload 219 MB of system dependencies. The existing `r-package-explorer:local` image was inspected instead: application source, tests, package manifest, lockfile, and Dockerfile matched the checkout; only the historical `scripts/evidence.py` copy differed among the 28 compared files. All integration evidence above used the **host checkout's** current evidence runner. A clean image rebuild was therefore not completed or claimed by this audit.

## Reproduction

With Docker running and the matching application image available:

```powershell
docker compose up -d --no-build --scale worker=2
python scripts/phase2_audit.py --check-extractor
docker compose exec -T worker npm test
docker compose exec -T worker npm run typecheck
docker compose exec -T worker npm run lint
python scripts/evidence.py smoke
python scripts/evidence.py failures
python scripts/evidence.py versions
python scripts/evidence.py crash
```

The standard evidence commands write to `artifacts/`. For this audit, the runner's `OUT` was redirected to `artifacts/phase2/verification/` so historical Phase 1 evidence remained intact. Fixture checks change local test records and briefly stop one project worker; the corpus-audit script itself is read-only. The public corpus was not changed.

## Acceptance checklist

- [x] Track 1 declared in README.
- [x] Step isolated on its own branch.
- [x] Live dataset inventory verified.
- [x] Structured content, versions, raw evidence, search, authentication, retries, and worker recovery checked.
- [x] Concrete cross-site and multi-hop evidence identified.
- [x] Blocking preparation tasks and scope limitations recorded.
- [x] User accepts Step 1.
- [x] Accepted branch merged into `main`.
