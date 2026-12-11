# Step 2: ontology and evaluation review

Date: December 11, 2026

Branch: `phase2/step-02-ontology-eval`, created from accepted Step 1 on `main` (`f2dad4f`).

Status: complete for review; not accepted, merged, or pushed.

## Deliverables

1. [Ontology v1](../graph/ontology.md): six node types (Package, Release, Person, License, Topic, Function) and eight allowed relationships, with endpoint/property rules, conservative identity matching, aliases, selector reuse, evidence requirements, and bounded recursive traversal semantics.
2. [30-question review](../eval/question-review.md) and [machine-readable questions](../eval/questions.json): expected answers, scoring facts, exact source URLs, document versions/hashes, source-block locators, and multi-hop gold paths.
3. [Frozen corpus manifest](../eval/corpus-manifest.json): 860 eligible package pages, excluding 10 rdrr discovery listings. [Source snapshots](../eval/source-evidence.json) retain the 24 documents needed for positive-evidence and refusal review.
4. [Corpus preparation contract](phase2-corpus-preparation.md): version-preserving METACRAN metadata backfill, package-page eligibility, boilerplate handling, field normalization, and explicit evaluation rebasing after data changes.
5. [Evaluation validator](../scripts/validate_phase2_eval.py), [regression tests](../tests/test_phase2_eval.py), and [validation results](../eval/validation.json).

## Design decisions

- Keep package identity separate from software release and crawl version. Source disagreement is retained in evidence; no global latest-version overwrite.
- Distinguish required Depends/Imports from optional Suggests. Runtime `R` constraints are observations, not dependencies on a fabricated package named R.
- Use conservative person resolution. Exact names alone across unrelated packages do not authorize a merge; identifiers and package context matter. Retain aliases and merge reasons for the later 20-merge audit.
- Extract topics and explicitly identified functions from prose; reuse selectors for known metadata. Do not classify every function-index item as a function or invent deprecation histories.
- Four multi-hop questions follow two dependency edges; four join dependencies to people, licenses, functions, or source-specific releases. Every path uses at least two stored pages.
- Evaluation gold answers, URLs, and paths are scoring-only data; none may be fed into query retrieval or answer generation.

## Verification

| Check | Result |
| --- | --- |
| Required question distribution | 10 single-fact, 6 multi-source, 8 multi-hop, 2 listing, 4 unanswerable |
| Exact source evidence | 49 excerpts validated against block/row/item locations and document versions/hashes |
| Live manifest comparison | All 860 eligible documents match the frozen revision |
| Multi-source scope | Each of six questions cites at least two sites |
| Multi-hop structure | Eight connected paths, each at least two edges and two source pages |
| Corpus-wide listing | Complete CRAN maintainer census checked, not only positive examples |
| Refusal review | Relevant package pages inspected; recorded searches reproduced over all 860 eligible documents, including irrelevant hits |
| New validator tests | 8 passed: baseline and rejection of fabricated quotes, wrong versions, disconnected paths, invented edges, wrong site scopes, positive refusal gold citations, and corpus drift |
| Full Python suite | 13 passed in the existing application image with this checkout mounted read-only |

The validator verifies evidence integrity and review reproducibility; it is not an answer correctness judge and does not prove the semantic interpretation of every sentence. Direct source review was performed by the agent, not an independent human reviewer. User review is still required for acceptance.

## What remains for later steps

- Implement model/provider interfaces and job infrastructure in Step 3.
- Implement the documented backfill and indexing eligibility rules before Step 4's first index. The 511 METACRAN records are still unchanged in PostgreSQL; this step specifies their repair rather than prematurely modifying the dataset.
- Explicitly revise the evaluation manifest and recheck source locators after the backfill. Current gold evidence uses existing paragraph/table blocks and does not rely on repaired fields.
- Implement chunking, model extraction, graph storage, retrieval, and UI in their own steps.
- Produce actual RAG/GraphRAG metrics in Step 9. No retrieval scores, merge-audit results, or model quality claims are fabricated here.

This is a bounded development set with repeated package families, not a held-out measure of general R-package expertise. See [the evaluation contract](../eval/README.md) for scoring details and limitations.

## Acceptance checklist

- [x] Separate Step 2 branch created from accepted `main`.
- [x] Ontology defines 4-8 node types and 5-10 edge types before extraction implementation.
- [x] Identity, aliases, source/version disagreement, and provenance rules documented.
- [x] All 30 questions grounded in stored data or explicitly reviewed as unanswerable.
- [x] Corpus snapshot pinned and live validation passed.
- [x] Step 1 preparation findings assigned to implementation before indexing.
- [ ] User accepts Step 2.
- [ ] Accepted branch merged into `main`.
