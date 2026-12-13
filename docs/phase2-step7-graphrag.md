# Step 7: GraphRAG retrieval

`POST /ask` accepts `mode: "graph"` and optional `depth` (default 2, range 1-6). It uses the same asynchronous status endpoint, authentication, owner isolation, citation contract, semantic verification and refusal behavior as baseline RAG. Hybrid search itself remains graph-independent.

Entity resolution uses canonical display names and current evidence-backed aliases found in the question. Package names preserve case and token boundaries; at most five seed identities are selected. No evaluation gold paths are used. This deterministic resolver can miss paraphrases and ambiguous names; it makes no model calls in the API.

PostgreSQL `WITH RECURSIVE` traversal keeps one frontier per depth and a visited-node set. It limits candidate edges to 2,000, incident edges per level to 40, depth to six and proof records per edge to three. Truncation is explicit. Dependencies are traversed by default; suggestions are included only when requested. Question terms select relevant terminal relationships. Reverse traversal is available for questions about incoming dependencies/authorship and for neighborhood inspection.

Both graph facts and proofs use the requested site/index scope and current evidence views. Supporting graph chunks are combined with hybrid results under the shared 16,000-character/1-10-chunk budget. Returned graph edges are restricted to evidence chunks actually supplied to generation. The response includes nodes, edges, source URLs, exact supporting spans, depth, seeds, coverage and truncation. Graph proofs guide joins; citations still point into original chunks and pass the same structural and semantic checks as RAG.

Graph and corpus signatures are pinned before inference and rechecked while advancing and polling. Changed graph evidence/configuration invalidates an answer even if page text has not changed. Pending extraction waits through `indexing_pending`; no active graph configuration is an explicit error. Rejected extraction and partial scope are exposed in coverage metadata. An empty entity match can fall back to hybrid evidence; it is visible as an empty seed/subgraph result.

## Verification

The real-model question “Give one example of a function provided by a package that abctools depends on, and name that dependency package” returned **adrop**, provided by **abind**, which **abctools** depends on. Its citations resolve to the rdrr abind page and CRAN abctools dependency field. The traversed graph contains a depth-one DEPENDS_ON edge and a depth-two PROVIDES_FUNCTION edge. [Saved evidence](phase2-step7-live-verification.json) includes the complete response and traversal.

The first development draft invented quotation text and was rejected. Supplying verbatim graph proof quotes in a versioned graph prompt produced the successful validated answer. This single example is a functional demonstration, not an accuracy benchmark.

All 36 TypeScript tests and 13 Python tests, type checking and lint passed. The isolated two-worker graph pipeline additionally verifies a Beta -> Alpha -> function path, an Alpha/Beta cycle at depth six, shallow-depth exclusion and bounded proofs. Live checks cover site filtering, exact name boundaries, evidence spans and graph signature changes. The baseline RAG pipeline runs against the new migration to check compatibility.

Run `scripts/verify-phase2-graphrag.ts` inside the API container with its boot script for the live example. Run `scripts/verify-phase2-graph.ts` against a fresh isolated graph test database for cycle/lifecycle checks. The available graph still covers the Step 6 twelve-page sample; larger corpus coverage and comparative evaluation remain Step 9 work. Step 8 exposes the graph inspection and Ask UI.
