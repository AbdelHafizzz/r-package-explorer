"""Read-only Phase 2 corpus audit. Run on the host with Docker Compose available."""
import argparse
from collections import Counter, defaultdict
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import subprocess
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
PUBLIC_SITES = ("cran", "rdrr", "metacran")


def sql(query):
    result = subprocess.run(
        ["docker", "compose", "exec", "-T", "db", "sh", "-c",
         'exec psql -X -v ON_ERROR_STOP=1 -At -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "$1"',
         "psql", query], cwd=ROOT, check=True, capture_output=True,
        text=True, encoding="utf-8",
    )
    return json.loads(result.stdout)


def current_version(document):
    return next(v for v in document["versions"] if v["version"] == document["version"])


def package_name(document):
    # URL-derived identity is an audit aid, not a replacement for selector repair.
    name = document["fields"].get("package")
    if name:
        return name
    path = urlsplit(document["url"]).path
    match = re.fullmatch(r"/pkg/([A-Za-z][A-Za-z0-9.]*)", path)
    return match[1] if match else None


def dependencies(fields):
    for kind in ("depends", "imports"):
        for name in re.findall(r"(?:^|,)\s*([A-Za-z][A-Za-z0-9.]*)", fields.get(kind, "")):
            if name != "R":
                yield kind, name


def summarize(documents):
    documents = sorted(documents, key=lambda d: d["url"])
    active = [d for d in documents if not d.get("removed", False)]
    packages = defaultdict(list)
    for document in active:
        if package_name(document):
            packages[package_name(document)].append(document)
    sites = {}
    for site in PUBLIC_SITES:
        subset = [d for d in active if d["site"] == site]
        versions = [current_version(d) for d in subset]
        sites[site] = {
            "active_documents": len(subset),
            "package_documents": sum(bool(package_name(d)) for d in subset),
            "missing_package_field": sum(not d["fields"].get("package") for d in subset),
            "empty_fields": sum(not d["fields"] for d in subset),
            "field_coverage": dict(sorted(Counter(k for d in subset for k in d["fields"]).items())),
            "block_types": dict(sorted(Counter(b["type"] for v in versions for b in v["blocks"]).items())),
            "empty_blocks": sum(not v["blocks"] for v in versions),
            "documents_with_headings": sum(any(re.fullmatch(r"h[1-6]", b["type"]) for b in v["blocks"]) for v in versions),
            "documents_with_multiple_versions": sum(len(d["versions"]) > 1 for d in subset),
        }
    chains = []
    seen = set()
    for start, docs in sorted(packages.items()):
        for document in docs:
            for first_kind, middle in dependencies(document["fields"]):
                for middle_doc in packages.get(middle, []):
                    for second_kind, end in dependencies(middle_doc["fields"]):
                        key = (start, first_kind, middle, second_kind, end)
                        if end not in packages or end in (start, middle) or key in seen:
                            continue
                        seen.add(key)
                        chains.append({
                            "packages": [start, middle, end],
                            "relations": [first_kind, second_kind],
                            "evidence": [
                                {"url": document["url"], "version": document["version"],
                                 "field": first_kind, "text": document["fields"][first_kind]},
                                {"url": middle_doc["url"], "version": middle_doc["version"],
                                 "field": second_kind, "text": middle_doc["fields"][second_kind]},
                            ],
                        })
    overlaps = [{"package": name, "sites": sorted({d["site"] for d in docs}),
                 "sources": [{"url": d["url"], "version": d["version"]} for d in docs]}
                for name, docs in sorted(packages.items()) if len({d["site"] for d in docs}) > 1]
    return {
        "active_public_documents": len(active),
        "unique_package_names": len(packages),
        "sites": sites,
        "listing_urls": [d["url"] for d in active if not package_name(d)],
        "cross_site_package_count": len(overlaps),
        "cross_site_examples": overlaps[:5],
        "two_hop_chain_count": len(chains),
        "two_hop_chains": chains,
        "notes": [
            "Only explicit Depends/Imports fields establish dependency edges in this audit.",
            "METACRAN identities may be inferred from /pkg/ URLs; this does not repair stored fields.",
            "This is a feasibility audit, not the final ontology or evaluation set.",
        ],
    }


def audit_extractor():
    documents = sql("""SELECT json_agg(d ORDER BY d.url) FROM (
      SELECT p.url,f.raw_html AS html FROM pages p JOIN versions v
      ON (v.page_id,v.version)=(p.id,p.version) JOIN page_fetches f ON f.id=v.raw_id
      WHERE p.site='metacran' AND NOT p.removed) d""") or []
    # Run the checkout's extractor in the worker's Python/lxml environment.
    # This reads saved HTML only; it neither fetches websites nor writes to the DB.
    code = """import sys,json,collections
payload=json.load(sys.stdin)
namespace={'__name__':'extract_audit'}
exec(payload['extractor'],namespace)
coverage=collections.Counter()
errors=[]
examples=[]
for document in payload['documents']:
    try:
        result=namespace['extract'](document['html'],document['url'])
        coverage.update(result['fields'].keys())
        if len(examples)<3:
            examples.append({'url':document['url'],'fields':result['fields']})
    except Exception as error:
        errors.append({'url':document['url'],'error':str(error)})
print(json.dumps({'documents':len(payload['documents']),
 'field_coverage':dict(coverage),'errors':errors,'examples':examples}))
"""
    extractor = (ROOT / "scripts/extract.py").read_text(encoding="utf-8")
    result = subprocess.run(
        ["docker", "compose", "exec", "-T", "worker", "python3", "-c", code],
        cwd=ROOT, input=json.dumps({"extractor": extractor, "documents": documents}),
        capture_output=True, text=True, encoding="utf-8", check=True,
    )
    return {"extractor_sha256": hashlib.sha256(extractor.encode()).hexdigest(),
            "mode": "in-memory only; no database changes", **json.loads(result.stdout)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--export", type=Path, help="Audit a saved export instead of the live database")
    parser.add_argument("--check-extractor", action="store_true",
                        help="Re-parse saved METACRAN HTML in memory using the current extractor")
    parser.add_argument("--output", type=Path, default=ROOT / "artifacts/phase2/audit.json")
    args = parser.parse_args()
    if args.export and args.check_extractor:
        parser.error("--check-extractor requires the live database, not --export")
    if args.export:
        documents = json.loads(args.export.read_text(encoding="utf-8"))
        source = str(args.export)
        database = None
    else:
        documents = sql("""SELECT coalesce(json_agg(d ORDER BY d.url),'[]'::json) FROM (
          SELECT p.id,p.url,p.site,p.version,p.removed,p.hash,v.fields,
          (SELECT json_agg(vv ORDER BY vv.version DESC) FROM versions vv WHERE vv.page_id=p.id) AS versions
          FROM pages p JOIN versions v ON (v.page_id,v.version)=(p.id,p.version)
          WHERE p.site IN ('cran','rdrr','metacran')
        ) d""")
        database = sql("""SELECT json_build_object(
          'migrations',(SELECT json_agg(name ORDER BY name) FROM schema_migrations),
          'pending_frontier',(SELECT count(*) FROM frontier WHERE state='queued'),
          'active_workers',(SELECT count(*) FROM workers WHERE seen>now()-interval '20 seconds'),
          'sites',(SELECT json_agg(s ORDER BY s.site) FROM (
            SELECT site,count(*) AS documents,count(*) FILTER(WHERE removed) AS removed
            FROM pages GROUP BY site) s),
          'missing_current_versions',(SELECT count(*) FROM pages p LEFT JOIN versions v
            ON (v.page_id,v.version)=(p.id,p.version) WHERE v.page_id IS NULL),
          'missing_public_raw_html',(SELECT count(*) FROM pages p JOIN versions v
            ON (v.page_id,v.version)=(p.id,p.version) LEFT JOIN page_fetches f ON f.id=v.raw_id
            WHERE p.site IN ('cran','rdrr','metacran') AND (f.raw_html IS NULL OR f.raw_html=''))
        )""")
        source = "live PostgreSQL via docker compose exec db; read-only queries"
    manifest = sorted((d["url"], d["version"], d["hash"]) for d in documents)
    report = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "source": source,
        "manifest_sha256": hashlib.sha256(json.dumps(manifest).encode()).hexdigest(),
        "database": database,
        **summarize(documents),
    }
    if args.check_extractor:
        report["metacran_extractor_check"] = audit_extractor()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Audited {report['active_public_documents']} public documents; "
          f"{report['cross_site_package_count']} cross-site packages; "
          f"{report['two_hop_chain_count']} explicit two-hop chains. Output: {args.output}")


if __name__ == "__main__":
    main()
