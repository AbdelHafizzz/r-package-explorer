# Step 6 checkpoint: graph extraction

Started December 13, 2026 on `phase2/step-06-graph-extraction`, from Step 5 merge `20051cd`. Step 5 implementation commit `94e278a` and its merge are pushed. The GitHub CLI login was invalid during this session; no pull request was created and hosted CI results have not been verified.

## Implemented

`src/graph-contract.ts` validates candidate JSON against ontology 1.0.0: six node types, eight relationship types, exact allowed properties, required fields, dependency kinds, explicit author roles, endpoint types, release/function parent-package consistency, ORCID format/checksum, and explicit email syntax. The R runtime cannot become a Package dependency. Input sizes and candidate counts are bounded.

Every candidate node and edge carries a quote and Unicode code-point offsets which must match the supplied chunk exactly. Duplicate local IDs, dangling endpoints, unknown fields, model-supplied canonical keys, and model-supplied URLs are rejected. Local IDs are candidate references only; they must never be persisted as canonical identities.

This validator establishes structure and exact quoted provenance. It does not prove semantic support, verify who owns an ORCID/email, resolve people, or decide whether an author is an organization. Those decisions belong to the extraction/resolution work below. It is not yet called by the existing `extract_chunk` primitive and writes no graph data.

Verification: Docker build, all 31 TypeScript tests and 13 Python tests, type checking and lint passed. Five new adversarial tests cover forged provenance, unknown schema fields, incompatible references, Unicode offsets, runtime/package confusion, exact software versions, ORCID checksum and author-role confusion.

## Remaining implementation

1. Reuse existing graph tables in migration 005; add extraction state/configuration, rejection logging, and merge-audit storage as needed. Preserve current-evidence filtering.
2. Normalize selector facts with exact chunk spans. Parse dependency lists outside parentheses, preserve runtime constraints as observations, and retain full license expressions.
3. Implement conservative identity resolution and evidence-backed aliases according to `graph/ontology.md`, including person name compatibility and identifier conflicts.
4. Replace the provisional extraction prompt with versioned ontology-constrained extraction. Pin prompt/model/chunk configuration in queued cache keys; validate and persist atomically with idempotent delivery and visible rejections.
5. Re-extract updated documents, immediately hide stale evidence, prune unsupported facts, and preserve facts supported independently by another current page.
6. Run isolated lifecycle/retry/cache tests and real-model examples; hand-check 20 actual merges and record errors as well as correct resolutions.

No Step 6 live extraction, merge audit, or lifecycle acceptance is claimed by this checkpoint. GraphRAG retrieval remains Step 7.
