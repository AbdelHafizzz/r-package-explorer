# R Package Explorer

A Node.js/TypeScript crawler for comparing R package documentation across CRAN, rdrr.io and METACRAN. PostgreSQL 17 stores the pg-boss queue, shared rate limits, raw responses, structured document versions, links and full-text index. A React dashboard exposes admin and viewer workflows. The local catalog and failures are repeatable with no supplier traffic.

## Phase 2: Track 1 - GraphRAG

Track 1 is selected. Phase 2 will extend this application with hybrid RAG, cited answers, and a provenance-backed knowledge graph in PostgreSQL. See [the implementation plan](docs/phase2-plan.md) and [the Step 1 readiness audit](docs/phase2-step1-audit.md). Each numbered step is implemented on a separate branch and merged into `main` only after user acceptance.

Step 2 defines [the ontology](graph/ontology.md), [30 checked evaluation questions](eval/question-review.md), and [corpus preparation requirements](docs/phase2-corpus-preparation.md). See [the Step 2 review](docs/phase2-step2-review.md) for acceptance status. Run `python scripts/validate_phase2_eval.py` for offline evidence validation or add `--live` to verify the frozen corpus against PostgreSQL. Retrieval and answer-quality metrics will be produced after the RAG implementations exist.

Step 3 model, queue, and pgvector storage infrastructure is implemented, verified, and accepted; see [the design and verification](docs/phase2-model-infrastructure.md) and [model trial](docs/phase2-model-trial.json). Defaults are local Nomic embeddings and Qwen 2.5 7B generation, with an optional `docker-compose.gpu.yml` override for NVIDIA. The database uses PostgreSQL 17 with pgvector. Model weights are not downloaded automatically on a fresh installation.

To reproduce the read-only corpus audit against the running Compose stack:

```powershell
python scripts/phase2_audit.py --check-extractor
```

The audit writes `artifacts/phase2/audit.json`; it does not crawl websites or change database records. The extractor check evaluates saved METACRAN HTML in memory. To inspect a saved export without Docker, use `python scripts/phase2_audit.py --export artifacts/public-documents.json`.

## Start on Windows

Use Docker Desktop with Linux containers. To preserve the original prototype, extract this ZIP into a **new** directory. Stop the old Compose app from its own directory with `docker compose stop` if it is still publishing port 15432. If you want to reuse the original database volume instead, use the original Compose project name and retain its original .env password. The migrations retain rows already in page_fetches. Avoid deleting volumes.

From the extracted directory containing docker-compose.yml:

```powershell
docker compose up -d --build --scale worker=2
docker compose ps
```

Open http://localhost:3000. A clean checkout generates local passwords in a private volume. To read the credentials for the two roles on your own machine:

```powershell
docker compose exec api cat /run/app-secrets/admin
docker compose exec api cat /run/app-secrets/viewer
```

Sign in as admin, choose **local-catalog**, select **full**, and click **Start crawl**. Once products are saved, open **Catalog**, search for **regression**, open a document and inspect its structured table. Choose **local-rendered** to exercise Chromium. Host PostgreSQL is bound to 127.0.0.1:15432. Inside Docker the connection is db:5432. For a fresh database, the default database name and user are apparel_sourcing and apparel; the database password is in /run/app-secrets/db. Existing .env credentials take precedence at initialization. Changing a password in .env later does not change an existing PostgreSQL role.

### Scale and inspect

```powershell
docker compose up -d --scale worker=4
docker compose logs -f worker
docker compose exec worker npm test
docker compose exec worker npm run typecheck
docker compose exec worker npm run lint
```

The original single-fetch scripts are still in src. To enqueue the original fixture from a container, run `docker compose exec -T worker sh scripts/boot.sh ./node_modules/.bin/tsx src/enqueue.ts http://fixtures/package.html`. The boot wrapper makes the generated database credentials available to new processes. Public URLs use the configured crawl route.

## Verify the assignment

The host evidence runner uses Python 3.10+ (standard library) and Docker Compose. On Windows use the Python launcher **py -3**. In CI use python3. It writes results to artifacts/. The crash test intentionally kills one worker from this Compose project and restores the replica count.

```powershell
.\scripts\finish.ps1
```

That command starts the app, captures Compose startup status, tests the API/roles, exercises real worker recovery, the four failure scenarios, versioning, and the benchmark, then rebuilds the PDF. On a system that blocks running downloaded PowerShell scripts, the commands are also available individually:

```powershell
py -3 scripts/evidence.py smoke
py -3 scripts/evidence.py crash
py -3 scripts/evidence.py failures
py -3 scripts/evidence.py versions
py -3 scripts/evidence.py benchmark
py -3 scripts/report.py --pdf
```

The benchmark warms the local catalog first, then crawls the same 546 URLs (520 product pages and 26 listing pages) with 1, 2 and 4 workers, at the same host limit. It verifies the URL sets and writes benchmark.csv, benchmark.json and benchmark.svg. Timing includes queueing and document persistence. More workers can hide latency until the host limit, database or parsing becomes the bottleneck.

**Public catalogs.** Read docs/SITES.md. The active profile uses CRAN (static), rdrr.io (JavaScript finder), and METACRAN (pagination). The completed public export contains 179, 180 and 511 cleaned documents respectively. Local synthetic package fixtures remain available for repeatable failure and scaling tests. Configure a real contact address and retain source URLs and licenses.

Set these in a local .env (or in the PowerShell environment), retaining your existing database settings:

```dotenv
SITES_FILE=config/sites.software.json
CRAWLER_CONTACT=your-actual-contact-address
```

Recreate the API and workers to load the profile. Use the dashboard for a small crawl of each first and inspect the returned pages. The public-crawls command targets 180 URLs for A/B and up to 520 URLs for C. The per-site budget counts listing pages as well as products. If a host blocks the request, the crawl records that outcome. Access restrictions should be respected. Each selected site must actually produce at least 100 cleaned documents.

```powershell
docker compose up -d --force-recreate --scale worker=2 api worker
py -3 scripts/evidence.py public-crawls
py -3 scripts/evidence.py export
```

Export verifies counts for each of three public site IDs. For catalogs that have remained unchanged, the separate controlled multi-version document provides the versioning demonstration allowed in the brief. Keep that companion clearly labeled and include it alongside the public sample.

**Generate the final report** after exporting the public documents:

```powershell
py -3 scripts/report.py --pdf
```

The optional video-generation tooling has been removed. The manual demonstration outline remains in docs/DEMO.md.

## API, CI and repository

docs/openapi.json specifies the routes, roles and input parameters. GET /health and the login handshake are public. Login returns an HTTP-only same-site session cookie and an API bearer token valid for eight hours. API data routes require a session; admin routes enforce the role on the server. The admin can retry a dead letter, and viewers can read the raw HTML by fetch ID. PostgreSQL uses a GIN index for keyword search.

.github/workflows/ci.yml builds containers, runs the linter, type check, unit tests and an integration smoke test on pushes and pull requests. GitHub Actions runs when you push the project to your repository. This handoff includes project-history.bundle with the development commits. To restore that history into a separate directory:

```powershell
git clone .\project-history.bundle ..\r-package-explorer-git
```

When you have a remote, push branch main and confirm passing CI before submitting the link. No remote or video host is configured in this ZIP.

## Where to read the code

Phase 2 Step 4 adds [version-aware chunking and indexing](docs/phase2-step4-indexing.md). [Step 5 adds baseline hybrid RAG](docs/phase2-step5-rag.md): queued `/search/hybrid` and `/ask` requests, status polling, validated claim-level citations, refusals, and current-evidence checks. [Step 6 adds graph construction](docs/phase2-step6-graph.md): queued extraction, ontology validation, evidence-backed entity resolution and update handling, with a [20-merge audit](graph/merge-audit.md). Its verified live graph covers twelve sampled pages; full-corpus extraction is available through the documented script. The Ask UI and GraphRAG retrieval remain later steps.

| Question | Files |
|---|---|
| How do multiple containers claim distinct jobs? | src/store.ts and src/worker.ts |
| Why can a repeated job save only one result? | db/002_add_job_id.sql and src/crawl.ts |
| Where are links, versions and search stored? | db/003_crawls.sql and src/crawl.ts |
| How do we enforce politeness? | src/policy.ts, src/network.ts and config/ |
| Why does a rendered page have two HTML fields? | src/network.ts and the page_fetches columns; raw_html is the HTTP source and rendered_html is the browser DOM. |
| What is read-only for a viewer? | src/api.ts and docs/openapi.json |
| How do I reproduce the numbers? | scripts/evidence.py, docs/phase1-report.pdf and artifacts/ after execution |

Verified before packaging: unit tests, source syntax, local catalog discovery and structured extraction, 520-document fixture sample, and HTTP 304/410 behavior. The full PostgreSQL/Compose stack, public-site counts, CI run, and distributed benchmark require execution in a Docker-enabled environment. The PDF marks unmeasured results as pending.
