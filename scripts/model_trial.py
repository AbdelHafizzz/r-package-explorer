"""Offline Step 3 model experiment, not production retrieval or the final evaluation.
Run with OLLAMA_BASE_URL set; saves raw answers and measured diagnostic scores.
"""
import json
import math
import os
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BASE = os.environ.get('OLLAMA_BASE_URL', 'http://localhost:11434')
OUT = ROOT / 'docs' / 'phase2-model-trial.json'


def call(path, data=None):
    req = urllib.request.Request(BASE + path, data=None if data is None else json.dumps(data).encode(),
                                 headers={'Content-Type': 'application/json'})
    with urllib.request.urlopen(req, timeout=600) as response:
        return json.load(response)


def cosine(a, b):
    return sum(x*y for x, y in zip(a, b)) / math.sqrt(sum(x*x for x in a) * sum(y*y for y in b))


def main():
    questions = json.loads((ROOT / 'eval/questions.json').read_text())['questions']
    ids = ['sf01', 'sf02', 'sf03', 'sf04', 'sf05', 'sf07', 'ms01', 'ms04', 'mh01', 'mh04']
    selected = [q for q in questions if q['id'] in ids]
    excerpts = {}
    for q in questions:
        for e in q.get('evidence', []):
            key = (e['source_url'], e['quote'])
            excerpts[key] = {'url': e['source_url'], 'text': e['source_url'] + '\n' + e['quote']}
    passages = list(excerpts.values())
    report = {'started_at': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
              'scope': 'Small diagnostic over reviewed gold excerpts; oracle-context generation. Not full-corpus Recall@5, end-to-end RAG, independent held-out evaluation, or an indexing-cost estimate.',
              'settings': {'temperature': 0, 'seed': 42, 'num_ctx': 4096, 'num_predict': 350},
              'passages': len(passages), 'installed_models': call('/api/tags')['models'],
              'embeddings': [], 'generation': [], 'api_cost_usd': 0,
              'cost_basis': 'local_zero_api_cost; excludes hardware and electricity'}
    def save():
        OUT.write_text(json.dumps(report, indent=2) + '\n')
    save()
    for model in ['nomic-embed-text', 'mxbai-embed-large']:
        start = time.monotonic()
        prefix = 'search_document: ' if model.startswith('nomic') else ''
        vectors = call('/api/embed', {'model': model, 'input': [prefix + p['text'] for p in passages], 'truncate': False})
        results = []
        for q in selected:
            prefix = 'search_query: ' if model.startswith('nomic') else 'Represent this sentence for searching relevant passages: '
            result = call('/api/embed', {'model': model, 'input': prefix + q['question'], 'truncate': False})
            ranked = sorted(range(len(passages)), key=lambda i: cosine(result['embeddings'][0], vectors['embeddings'][i]), reverse=True)
            urls = list(dict.fromkeys(passages[i]['url'] for i in ranked))[:5]
            expected = set(q['expected_source_urls'])
            results.append({'id': q['id'], 'top5_urls': urls, 'any_source_at5': bool(expected.intersection(urls)),
                            'all_sources_at5': expected.issubset(urls)})
        report['embeddings'].append({'model': model, 'dimensions': len(vectors['embeddings'][0]),
                                     'elapsed_ms': round((time.monotonic()-start)*1000), 'results': results,
                                     'any_source_at5': sum(r['any_source_at5'] for r in results)/len(results),
                                     'all_sources_at5': sum(r['all_sources_at5'] for r in results)/len(results)})
        save()
        print('Completed embedding trial:', model, flush=True)
    generation_ids = ['sf01', 'sf02', 'sf05', 'sf07', 'ms01', 'mh01', 'ua03', 'ua04']
    for model in ['gemma3:4b', 'qwen2.5:7b']:
        for q in [q for q in questions if q['id'] in generation_ids]:
            evidence = q.get('evidence', []) if q['category'] != 'unanswerable' else []
            context = '\n'.join(f"[{i+1}] {e['source_url']}\n{e['quote']}" for i, e in enumerate(evidence))
            start = time.monotonic()
            result = call('/api/chat', {'model': model, 'stream': False, 'format': 'json', 'options': report['settings'],
                         'messages': [{'role': 'system', 'content': 'Answer only using supplied evidence. Return JSON with answer (string), citations (array of evidence numbers), and refused (boolean). If evidence is insufficient, refuse and use no citations. Never invent facts. Keep the answer concise.'},
                                      {'role': 'user', 'content': q['question'] + '\nEVIDENCE:\n' + (context or '(none)')}]})
            text = result['message']['content']
            try:
                parsed = json.loads(text)
                valid = isinstance(parsed.get('answer'), str) and isinstance(parsed.get('refused'), bool) and isinstance(parsed.get('citations'), list)
                citations_valid = valid and all(type(i) is int and 1 <= i <= len(evidence) for i in parsed['citations'])
            except (ValueError, AttributeError):
                parsed, valid, citations_valid = {}, False, False
            report['generation'].append({'model': model, 'id': q['id'], 'expected_answer': q['expected_answer'],
                'raw_answer': text, 'json_schema_valid': valid, 'citation_ids_valid': citations_valid,
                'refusal_matches': parsed.get('refused') == (q['category'] == 'unanswerable'),
                'elapsed_ms': round((time.monotonic()-start)*1000),
                'input_tokens': result.get('prompt_eval_count'), 'output_tokens': result.get('eval_count')})
            save()
            print('Completed generation trial:', model, q['id'], flush=True)
    report['finished_at'] = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
    save()


if __name__ == '__main__':
    main()
