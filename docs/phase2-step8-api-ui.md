# Step 8: API and user interface

The dashboard now includes Ask and Graph tabs alongside the existing crawl and catalog views. Ask submits queued RAG or GraphRAG questions, polls `/rag/requests/:id`, shows progress and numbered citations, and exposes the graph used by an answer. Citations include exact supporting text, source URLs, site and document version. Failed, refused and stale answers have explicit states; stale results are withheld. Signing out clears the remembered request.

Graph search uses `GET /graph/nodes?q=` and opens `GET /graph/nodes/:id/neighbors?depth=`. Node buttons navigate neighborhoods; relationship buttons highlight edges and reveal their source proofs. Site filters apply to current evidence, depth is bounded to 1–6, and coverage/truncation are explicit. `/graph/status` exposes availability and coverage. These read-only endpoints use the existing authenticated viewer/admin boundary and perform no model calls. Search and neighborhood reads use a repeatable-read transaction with a five-second statement timeout.

The OpenAPI document describes queued responses, polling, failure/stale states and graph response structures. Regenerate it with `python3 scripts/build_openapi.py`.

## Verification

Verified on December 13, 2026:

- Docker image and UI bundle build; lint and TypeScript checks; 36 TypeScript tests and 13 Python tests.
- Isolated two-worker graph lifecycle regression, including current-only evidence, cache reuse, duplicate delivery, retries/recovery, stale-edge pruning and independent support preservation. Added API checks cover authentication, viewer write denial, node search, neighborhoods, invalid scope/depth and unknown nodes.
- Live Chromium checks cover viewer/admin access, RAG and two-hop GraphRAG answers, citation navigation, graph search, selected-edge evidence, desktop/mobile layouts, failure/refusal/stale rendering and logout cleanup. Failure/refusal/stale UI cases use browser response interception; lifecycle behavior is covered separately by backend regressions.

The committed [verification record](phase2-step8-verification.json) records the checks. Screenshots are retained locally under `artifacts/step8/`.

To reproduce the UI check against the running populated stack:

```sh
docker compose exec -T api sh scripts/boot.sh ./node_modules/.bin/tsx scripts/verify-phase2-ui.ts
```

Run `scripts/verify-phase2-graph.ts` in a freshly migrated isolated database named `phase2_step6_check` or `phase2_step6_check_<suffix>`. The script refuses other database names.

## Scope and limitations

The graph still covers the twelve-page sample from Step 6. Broader extraction and comparative evaluation remain Step 9. The diagram displays at most 24 nodes; all returned nodes remain available as buttons, and relationships are selectable below it. Graph neighborhoods refresh every 15 seconds; completed answers are rechecked every 10 seconds for stale evidence.
