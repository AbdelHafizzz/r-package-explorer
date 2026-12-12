"""Validate frozen evaluation evidence; no model calls and no database writes."""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import re
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
COUNTS = {"single_fact": 10, "multi_source": 6, "multi_hop": 8, "listing": 2, "unanswerable": 4}
ENDPOINTS = {
    "DEPENDS_ON": ("Package", "Package"), "SUGGESTS": ("Package", "Package"),
    "HAS_RELEASE": ("Package", "Release"), "AUTHORED_BY": ("Package", "Person"),
    "MAINTAINED_BY": ("Package", "Person"), "LICENSED_UNDER": ("Package", "License"),
    "COVERS": ("Package", "Topic"), "PROVIDES_FUNCTION": ("Package", "Function"),
}
PATTERNS = {
    "cran": ("cran.r-project.org", r"/web/packages/[A-Za-z][A-Za-z0-9.]*/index\.html"),
    "rdrr": ("rdrr.io", r"/cran/[A-Za-z][A-Za-z0-9.]*/"),
    "metacran": ("r-pkg.org", r"/pkg/[A-Za-z][A-Za-z0-9.]*"),
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, ensure_ascii=False,
                                    separators=(",", ":")).encode()).hexdigest()


def eligible(document):
    u = urlsplit(document["url"])
    host, path = PATTERNS.get(document["site"], (None, r"(?!)"))
    return (not document.get("removed", False) and u.scheme == "https" and
            u.hostname == host and not u.username and not u.password and
            not u.query and not u.fragment and bool(re.fullmatch(path, u.path)))


def manifest_entry(document):
    return {"document_id": str(document["id"]), "source_url": document["url"],
            "site": document["site"], "document_version": document["version"],
            "content_hash": document["hash"]}


def locate(document, locator):
    require(isinstance(locator, list) and len(locator) >= 3 and locator[0] == "blocks",
            "Evidence locator must address a source block")
    value = document
    for part in locator:
        require(not isinstance(part, int) or part >= 0, "Negative evidence index")
        value = value[part]
    if isinstance(value, list):
        require(all(isinstance(v, str) for v in value), "Evidence row must contain strings")
        value = " | ".join(value)
    require(isinstance(value, str), "Evidence must resolve to text")
    return value


def validate(question_set, manifest, source_evidence, full_corpus=None):
    revision = question_set["corpus_revision"]
    require(revision == manifest["corpus_revision"] == source_evidence["corpus_revision"],
            "Corpus revisions disagree")
    entries = manifest["documents"]
    require(digest(entries) == manifest["manifest_sha256"], "Manifest checksum mismatch")
    require(len(entries) == manifest["eligible_documents"], "Manifest document count mismatch")
    by_url = {d["source_url"]: d for d in entries}
    require(len(by_url) == len(entries), "Duplicate manifest URLs")
    require(len({d["document_id"] for d in entries}) == len(entries), "Duplicate manifest IDs")
    require(dict(Counter(d["site"] for d in entries)) == manifest["site_counts"], "Site counts mismatch")
    for entry in entries:
        require(eligible({"url": entry["source_url"], "site": entry["site"]}), "Ineligible manifest URL")
        require(isinstance(entry["document_version"], int) and entry["document_version"] > 0,
                "Invalid manifest version")
        require(bool(re.fullmatch(r"[0-9a-f]{64}", entry["content_hash"])), "Invalid content hash")
    source_docs = source_evidence["documents"]
    require(digest(source_docs) == source_evidence["payload_sha256"], "Evidence payload checksum mismatch")
    stored = {d["url"]: d for d in source_docs}
    require(len(stored) == len(source_docs), "Duplicate source evidence URLs")
    for source_url, doc in stored.items():
        require(manifest_entry(doc) == by_url.get(source_url), "Source evidence does not match manifest")
    corpus = None
    if full_corpus is not None:
        corpus = {d["url"]: d for d in full_corpus if eligible(d)}
        actual = sorted((manifest_entry(d) for d in corpus.values()), key=lambda d: d["source_url"])
        require(actual == entries, "Live/export corpus drift: explicitly rebase the evaluation revision")
        for source_url, doc in stored.items():
            actual_doc = corpus[source_url]
            require(doc["blocks"] == actual_doc["blocks"] and doc["fields"] == actual_doc["fields"],
                    "Stored evidence differs from corpus payload")
    questions = question_set["questions"]
    require(dict(Counter(q["category"] for q in questions)) == COUNTS, "Question category counts mismatch")
    require(len({q["id"] for q in questions}) == len(questions), "Duplicate question IDs")
    checked_quotes = 0
    for question in questions:
        prefix = question["id"] + ": "
        require(bool(question["question"].strip()) and bool(question["expected_answer"].strip()), prefix + "Empty question/answer")
        require(bool(question["required_facts"]), prefix + "Missing scoring rubric")
        require(question["review"]["status"] == "checked_against_stored_sources", prefix + "Not reviewed")
        require(set(question["site_filter"]) <= set(PATTERNS), prefix + "Unknown site filter")
        refs = question["evidence"]
        require(question["expected_source_urls"] == list(dict.fromkeys(e["source_url"] for e in refs)),
                prefix + "Expected URLs do not match evidence")
        for ref in refs:
            source_url = ref["source_url"]
            require(source_url in stored, prefix + "Missing evidence document")
            expected = by_url[source_url]
            require(all(ref[k] == expected[k] for k in ("document_id", "document_version", "content_hash")),
                    prefix + "Wrong evidence provenance")
            require(not question["site_filter"] or expected["site"] in question["site_filter"],
                    prefix + "Evidence outside requested sites")
            require(ref["quote"] == locate(stored[source_url], ref["locator"]), prefix + "Quote/locator mismatch")
            checked_quotes += 1
        category = question["category"]
        if category != "unanswerable":
            require(bool(refs), prefix + "Answerable question has no evidence")
        if category == "multi_source":
            require(len({by_url[e["source_url"]]["site"] for e in refs}) >= 2, prefix + "Needs two sites")
        if category == "multi_hop":
            path = question["gold_path"]
            require(len(path) >= 2, prefix + "Needs at least two hops")
            path_urls = set()
            for index, edge in enumerate(path):
                require(ENDPOINTS.get(edge["relation"]) == (edge["source_type"], edge["target_type"]),
                        prefix + "Invalid ontology edge/endpoints")
                if index:
                    require(path[index-1]["to"] == edge["from"] and path[index-1]["target_type"] == edge["source_type"],
                            prefix + "Disconnected gold path")
                ref_index = edge["evidence_index"]
                require(isinstance(ref_index, int) and 0 <= ref_index < len(refs), prefix + "Invalid path evidence index")
                path_urls.add(refs[ref_index]["source_url"])
                if edge["relation"] == "DEPENDS_ON":
                    require(edge["properties"].get("kind") in ("depends", "imports"), prefix + "Invalid dependency kind")
            require(len(path_urls) >= 2, prefix + "Path must use facts on different pages")
        if category == "listing":
            require(bool(question["expected_items"]) and len(set(question["expected_items"])) == len(question["expected_items"]),
                    prefix + "Invalid listing gold items")
            if corpus is not None and "census" in question:
                census = question["census"]
                found = sorted(d["fields"]["package"] for d in corpus.values()
                               if d["site"] == census["site"] and
                               d["fields"].get(census["field"], "").split("<")[0].strip() == census["name"])
                require(found == sorted(question["expected_items"]), prefix + "Incomplete/incorrect corpus census")
        if category == "unanswerable":
            require(not refs and not question["expected_source_urls"], prefix + "Refusal cannot have positive gold sources")
            require(bool(question["reviewed_source_urls"]) and all(u in stored for u in question["reviewed_source_urls"]),
                    prefix + "Missing refusal review sources")
            review = question["absence_review"]
            require(bool(review["reason"]) and bool(review["patterns"]), prefix + "Missing refusal review")
            if corpus is not None:
                require(review["corpus_documents_searched"] == len(corpus), prefix + "Wrong absence search scope")
                hits = []
                for pattern in review["patterns"]:
                    for doc in corpus.values():
                        for match in re.finditer(pattern, json.dumps(doc["blocks"], ensure_ascii=False), re.I):
                            hits.append({"pattern": pattern, "source_url": doc["url"], "matched_text": match.group()})
                order = lambda hit: (hit["pattern"], hit["source_url"], hit["matched_text"])
                require(sorted(hits, key=order) == sorted(review["hits"], key=order), prefix + "Absence search results changed")
    return {"status": "passed", "corpus_revision": revision, "category_counts": COUNTS,
            "eligible_documents": len(entries), "support_documents": len(stored),
            "verified_quotes": checked_quotes, "full_corpus_checks": corpus is not None,
            "note": "Checks provenance/structure/census/search reproducibility, not answer quality metrics or a human review."}


def load_export(path):
    documents = json.loads(path.read_text(encoding="utf-8"))
    for doc in documents:
        if "versions" in doc:
            current = next(v for v in doc["versions"] if v["version"] == doc["version"])
            doc["blocks"], doc["fields"] = current["blocks"], current["fields"]
    return documents


def render_review(question_set):
    lines = ["# Evaluation question review", "",
             "Corpus revision: `" + question_set["corpus_revision"] + "`. Agent-checked against stored source blocks; this corpus revision awaits user acceptance.",
             "", "Generated from `questions.json`; edit JSON first and regenerate this view.", ""]
    for question in question_set["questions"]:
        lines.extend(["## " + question["id"] + " - " + question["category"], "",
                      question["question"], "", "**Expected answer:** " + question["expected_answer"], ""])
        for ref in question["evidence"]:
            url = ref["source_url"]
            lines.extend([f"Source: [{url}]({url}); document {ref['document_id']}, version {ref['document_version']}.",
                          "", "> " + ref["quote"].replace("\n", "\n> "), ""])
        if "gold_path" in question:
            lines.extend(["Path: " + "; ".join(e["from"] + " --" + e["relation"] + "--> " + e["to"]
                                               for e in question["gold_path"]), ""])
        if "absence_review" in question:
            lines.extend(["**Absence review:** " + question["absence_review"]["reason"], "",
                          "Reviewed package pages: " + ", ".join(f"[{u}]({u})" for u in question["reviewed_source_urls"]), ""])
    return "\n".join(lines).rstrip() + "\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group()
    source.add_argument("--export", type=Path)
    source.add_argument("--live", action="store_true")
    parser.add_argument("--output", type=Path)
    parser.add_argument("--review-output", type=Path, help="Regenerate the readable question review after validation")
    args = parser.parse_args()
    corpus = load_export(args.export) if args.export else None
    if args.live:
        from phase2_audit import sql
        corpus = sql("""SELECT coalesce(json_agg(d ORDER BY d.url),'[]'::json) FROM (
          SELECT p.id,p.url,p.site,p.version,p.hash,p.removed,v.fields,v.blocks FROM pages p
          JOIN versions v ON (v.page_id,v.version)=(p.id,p.version)
          WHERE p.site IN ('cran','rdrr','metacran') AND NOT p.removed) d""")
    read = lambda name: json.loads((ROOT / "eval" / name).read_text(encoding="utf-8"))
    question_set = read("questions.json")
    result = validate(question_set, read("corpus-manifest.json"), read("source-evidence.json"), corpus)
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    if args.review_output:
        args.review_output.parent.mkdir(parents=True, exist_ok=True)
        args.review_output.write_text(render_review(question_set), encoding="utf-8")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
