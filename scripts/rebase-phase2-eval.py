"""Explicitly re-pin unchanged gold answers/quotes to a repaired corpus export."""
import argparse
from collections import Counter
from datetime import datetime, timezone
import json
from pathlib import Path
from validate_phase2_eval import ROOT, digest, eligible, locate, manifest_entry, validate, render_review


def rebase(corpus, revision, absence_review=None):
    read = lambda name: json.loads((ROOT / 'eval' / name).read_text(encoding='utf-8'))
    questions, manifest, evidence = (read(n) for n in ('questions.json', 'corpus-manifest.json', 'source-evidence.json'))
    previous = questions['corpus_revision']
    if revision == previous:
        raise ValueError('Choose an explicit new revision')
    current = {d['url']: d for d in corpus if eligible(d)}
    for question in questions['questions']:
        if question['id'] in (absence_review or {}):
            review = absence_review[question['id']]
            question['absence_review']['hits'].extend(review['additional_hits'])
            question['absence_review']['rebase_review'] = review['reason']
        for ref in question['evidence']:
            doc = current[ref['source_url']]
            # Locate the exact reviewed text again; never rewrite answers or quotes.
            candidates = []
            for i, block in enumerate(doc['blocks']):
                locators = [['blocks', i, 'text']] if 'text' in block else []
                for key in ('rows', 'items'):
                    locators += [['blocks', i, key, j] for j in range(len(block.get(key, [])))]
                candidates += [loc for loc in locators if locate(doc, loc) == ref['quote']]
            if not candidates:
                raise ValueError(f"Reviewed quote missing: {question['id']} {ref['source_url']}")
            ref.update({k: v for k, v in manifest_entry(doc).items() if k != 'site'})
            ref['locator'] = ref['locator'] if ref['locator'] in candidates else candidates[0]
    entries = sorted((manifest_entry(d) for d in current.values()), key=lambda d: d['source_url'])
    manifest.update(documents=entries, manifest_sha256=digest(entries), eligible_documents=len(entries),
                    site_counts=dict(Counter(d['site'] for d in current.values())),
                    captured_at=datetime.now(timezone.utc).isoformat(), previous_revision=previous,
                    source='Current PostgreSQL versions after audited metadata backfill; original raw fetches retained')
    evidence['documents'] = [{key: current[d['url']][key] for key in d} for d in evidence['documents']]
    evidence['payload_sha256'] = digest(evidence['documents'])
    for item in (questions, manifest, evidence):
        item['corpus_revision'] = revision
    result = validate(questions, manifest, evidence, corpus)
    # All checks (including listing census and refusal searches) precede file writes.
    for name, value in zip(('questions.json','corpus-manifest.json','source-evidence.json'),(questions,manifest,evidence)):
        (ROOT/'eval'/name).write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    (ROOT/'eval'/'question-review.md').write_text(render_review(questions),encoding='utf-8')
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--export', type=Path, required=True)
    parser.add_argument('--revision', required=True)
    parser.add_argument('--absence-review', type=Path)
    args = parser.parse_args()
    review = json.loads(args.absence_review.read_text(encoding='utf-8')) if args.absence_review else None
    print(json.dumps(rebase(json.loads(args.export.read_text(encoding='utf-8')),args.revision,review),indent=2))
