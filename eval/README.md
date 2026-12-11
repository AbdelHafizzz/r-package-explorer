# Phase 2 evaluation set

Revision: `phase2-2026-12-11-v1`. Track 1, Step 2; awaiting acceptance.

This is the reviewed design/development set, not an independent held-out benchmark. Questions intentionally cover the actual bounded package corpus; multi-hop cases are concentrated in the ABC and actigraphy package families where complete supporting paths exist. Do not generalize eventual scores to all R packages.

| Category | Questions |
| --- | ---: |
| Single fact | 10 |
| Multi-source | 6 |
| Multi-hop | 8 |
| Listing | 2 |
| Unanswerable | 4 |

## Files

- `questions.json`: question text, expected answer, required facts, source URLs, exact evidence locators, and review notes. Multi-hop questions also include scoring-only gold paths. Its top-level `questions` array is the runner's input.
- `corpus-manifest.json`: all 860 eligible document IDs, URLs, versions, and content hashes; excludes 10 discovery listings and all local fixtures. The SHA-256 covers canonical JSON of the sorted manifest entries.
- `source-evidence.json`: 24 source-document snapshots needed to inspect positive citations and directly review the package pages relevant to refusals. Original structured blocks and fields are retained; this is not the entire retrieval corpus. Its independent payload checksum detects accidental edits.
- `question-review.md`: readable questions, answers, evidence, and refusal-review notes generated from the JSON for user review. `questions.json` remains authoritative.
- `validation.json`: structural/provenance/corpus verification results. **These are not retrieval or answer-quality scores.**

Source pages were inspected by the Codex agent; this is explicitly not labeled an independent human review. No LLM judge or model API was used. The later required 20-merge audit and any 10-answer judge agreement check are separate tasks, not satisfied here.

## Validate

From the repository root:

```powershell
python scripts/validate_phase2_eval.py
python scripts/validate_phase2_eval.py --live
python scripts/validate_phase2_eval.py --export artifacts/public-documents.json
python -m unittest discover -s tests -p test_phase2_eval.py
python scripts/validate_phase2_eval.py --review-output eval/question-review.md
```

The default check works offline using committed files: counts, hashes, source-version references, exact block/row/item quotes, site filters, and graph-path structure. `--live` additionally compares the full manifest with current PostgreSQL data and reruns listing completeness and refusal searches. `--export` supports both the Phase 1 versioned export and a flat current-document export. The validator makes no network/model calls except local Docker access in live mode, and never modifies the database.

The 49 evidence records use zero-based locators into `blocks`. A table row quote joins its original cell texts with ` | `; that separator is a review convention, not a literal HTML span. Future chunk citations must map the actual cell/row text into the chunk, not search raw HTML for the review separator.

## Question scope and scoring contract

All questions refer to this stored snapshot, even if a public website later changes. `site_filter` contains only a user-visible filter; an empty array means all eligible public sites. Cross-site questions intentionally request source-specific observations, including disagreements.

For the later API runner, send only question text, site filter, and selected retrieval mode. Never send expected answers, expected source URLs, evidence, gold paths, or absence-review terms to retrieval/generation. Keep these files out of the index and application prompts. Gold paths use display labels, not resolved database IDs; application entity resolution must discover them independently.

- **Recall@5:** for each answerable question, check whether any expected source URL appears among the five highest-ranked returned retrieval entries. Apply the same entry/ranking convention in RAG and GraphRAG; do not retrospectively insert cited gold sources into the ranking. Unanswerable questions have no positive gold URLs and are excluded from this denominator.
- **Required-source coverage:** separately report the fraction of expected source URLs retrieved, and whether every required source was retrieved. This catches a multi-source/multi-hop answer that found just one page despite a Recall@5 hit.
- **Correctness:** initially score each answer 1 only when it satisfies all required factual claims and has no material unsupported claim; otherwise 0. Accept semantically equivalent wording and `>=`/`≥` normalization. Require source attribution for conflicting versions and the requested path/intermediate entity for multi-hop answers. List answers must contain all expected items with no unsupported additions.
- **Citations:** check that each factual claim is supported by a retrieved chunk and that snippets correspond to their cited sources. Report citation support separately; an answer containing a correct value with fabricated support is not a successful cited answer.
- **Refusals:** report correctly refused unanswerable questions divided by 4. A correct refusal says the stored evidence is insufficient and does not invent the requested fact or assert the premise false. A helpful reference to nearby documentation is allowed at runtime, but there is no positive gold URL for an absent answer.
- Report metrics per category and compare both chunking settings and both modes on the same frozen revision. If using an LLM judge later, hand-check 10 answers and report agreement as required by the assignment.

## Review method and limitations

All 26 answerable questions have direct block/row/item support. Each of the six multi-source questions cites at least two sites. All eight multi-hop questions require an explicit two-edge path supported across at least two pages; intermediate package names are withheld where possible so traversal must resolve them from descriptions. Some paths end in a Person, License, Function, or Release, and four use two dependency edges.

The maintainer listing was checked against all eligible CRAN pages, not just the two positive examples. The second listing is explicitly limited to functions named in one description, so it does not pretend to be a complete function manual.

For refusals, the relevant package pages on all available sites were reviewed directly, and recorded searches were run across all 860 eligible documents. Search results alone cannot prove absence. The paid-support search produced four irrelevant matches (mathematical support notation and unrelated funding); the afill search produced three descriptions about replacing **array data**, not replacing the function. These hits and their interpretation are retained in JSON.

## Rebase after corpus preparation

METACRAN evidence is taken from existing version-1 paragraph blocks; no answer depends on uncommitted repaired selector fields. A metadata backfill will change versions/hashes and must cause the live validator to fail until an explicit revision is reviewed. Follow [the corpus preparation contract](../docs/phase2-corpus-preparation.md): preserve historical versions, re-locate quotes against new current blocks, recheck questions, and bump the corpus revision. Do not silently rewrite expected answers in response to system mistakes.
