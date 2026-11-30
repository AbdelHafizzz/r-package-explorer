"""Build a printable report. Use measured evidence from artifacts/ when available."""
from pathlib import Path
import html,json,os,shutil,subprocess,sys,tempfile
from platform import system
base=Path(__file__).resolve().parents[1]
out=base/'docs'; out.mkdir(exist_ok=True)
art=base/'artifacts'
def read(name):
    p=art/name
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else None
def table(headers,rows):
    return "<table><thead><tr>"+''.join('<th>'+html.escape(str(c))+'</th>' for c in headers)+"</tr></thead><tbody>"+''.join('<tr>'+''.join('<td>'+html.escape(str(c))+'</td>' for c in row)+'</tr>' for row in rows)+"</tbody></table>"
def diagram(name):
    return '<svg' + (out/(name+'.svg')).read_text().split('<svg',1)[1]
def section(title,body):
    return '<section><header>APPAREL SOURCING &nbsp; / &nbsp; DISTRIBUTED SYSTEMS</header><h1>'+title+'</h1>'+body+'</section>'
pages=[]
pages.append(section("Crawling wholesale apparel catalogs",'''<p class="lead">A buyer can compare the specifications of a hoodie or tee across catalogs and inspect when the published information changed.</p>
<h2>Catalog selection</h2>'''+table(['Role','Public candidate','Scope and evidence'],[
('A · Static','AWDis','Product finder lists 147 styles. English catalog pagination and product details expose fabric, weight and decoration options.'),
('B · JavaScript','ScrapingCourse','One practice host. Browser rendering for its JavaScript challenge; HTTP for discovery and product details in its 188-item shop.'),
('C · Paginated','Blankstyle','The T-shirts listing showed 1,339 results and 36 items per page. Limit each crawl by hostname, path, depth and page budget.')])+'''
<p>The supplier profiles are research candidates. Check current access and redistribution conditions before a public run. Controlled local catalogs are separately identified by their local site IDs.</p>
<h2>Access and rate limits</h2><p>Workers identify themselves as ApparelCourseBot and require a contact for external sites. They check the origin's robots rules before every fetch. AWDis and Blankstyle use a 2 s and 2.5 s request interval respectively. ScrapingCourse uses 1.5 s. A separate local catalog permits faster repeatable benchmarks.</p>
<p>Blankstyle restricts commercial reuse or personal gain without prior written permission. AWDis publishes separate media conditions. The program extracts text and tables, avoids media downloads, and excludes login and checkout paths through its scope rules. Excluded stores include BulkApparel, Independent Trading Co. and Livostyle's storefront.</p>
<p class="note">Sources, URLs, exclusions and unresolved access checks are documented in docs/SITES.md. This report does not assert a right to commercial reuse.</p>'''))
pages.append(section('Architecture and decisions',diagram('architecture')+table(['Choice','Alternative considered','Trade-off'],[
('Node.js + TypeScript','Python throughout','Familiarity with React/TypeScript keeps tool learning focused on distribution. A small lxml subprocess handles static HTML.'),
('PostgreSQL + pg-boss','BullMQ + Redis','The student selected a PostgreSQL-backed queue to learn PostgreSQL. Job scheduling and URL reservation can share a transaction; heavy traffic competes with queries for database resources.'),
('Shared timing row per hostname','Per-worker sleep or Redis bucket','Every container uses the same PostgreSQL clock. Added workers improve throughput across available work but increasingly contend on a busy host.'),
('Native PostgreSQL full-text search','External search service','GIN index, ranked keyword results and highlights use the existing database. No typo-tolerance or independent search scaling.'),
('React with polling','Server-rendered dashboard or WebSockets','Selected React for the operator UI; a two-second polling interval keeps the live view simple.'),
('HTTP / Chromium per site','Browser for every page','HTTP keeps static requests cheap. Chromium evaluates JavaScript on configured pages and respects the same host policy for requests.')])))

pages.append(section('The life of a URL',diagram('lifecycle')+'''<h2>Enqueue and recovery</h2><p>The frontier has a unique key on crawl ID and normalized URL. One transaction holds the run row lock, checks the remaining budget, reserves each eligible URL and sends its pg-boss job. A rollback discards the reservation and the job together.</p><p>A robots denial records a skip. A timeout, HTTP 429 or 503 fails an attempt. pg-boss applies exponential backoff with jitter. Retry-After postpones the shared host clock. Exhaustion sends the original task to a dead-letter queue. A durable record holds URL, error and attempts for admin retry.</p>'''))
pages.append(section('Crash recovery and storage',diagram('recovery')+'''<h2>Durable records</h2>'''+table(['Table','Meaning'],[
('runs / frontier','One run per site at a time. Each URL tracks depth, logical job, state, attempts and last error.'),
('page_fetches','URL, status, time, original HTML, optional rendered HTML, unique job ID. Legacy standalone fetches may have no job ID.'),
('pages / versions','Stable page identity plus append-only structured snapshots, source links, SHA-256, fetch ID and version number. An explicit 404/410 flags removal.'),
('hosts / robots_cache','Host-level request schedule and expiring robots rules shared across containers.'),
('workers / dead_jobs','Worker heartbeats and recoverable failed-job records.'),
('sessions','Expiring hashed tokens with admin or viewer role.')])+'''<p>Static re-crawls send ETag and Last-Modified validators when supplied. A 304 reuses saved links. For a 200, the cleaner removes navigation, scripts, ads and footers, validates a title and typed blocks, and extracts lists, tables, links and apparel attributes. Changed content receives a new version; the old version remains queryable.</p>'''))
bench=read('benchmark.json');smoke=read('smoke.json');crash=read('crash.json');errors=read('failures.json');versions=read('versions.json');export=read('public-documents.json')
evidence=[('Unit checks','Verified in development','URL normalization, robots patterns, retry timing, cleaned hash and saved HTML extraction.'),('Local fixture','Verified in development','26 catalog listings, 520 extracted products, controlled 429/503, timeout, 304 and 410 responses.'),('Original prototype','Observed in the student session','Two Docker workers started. One claimed a hoodie job and saved HTTP 200; the job reached completed.')]
for name,data,summary in [('Full-stack smoke',smoke,'Both roles, permissions, browser and static paths, raw HTML and search.'),('Crash and retry',crash,'Retry completed with one durable write.'),('Network and DLQ',errors,'Observed timeout, repeated 503 and throttling recovery.'),('Versioning',versions,'Verified changed, unchanged and removed outcomes.')]:
    evidence.append((name,'Measured' if data else 'Awaiting Docker run',summary if data else 'scripts/evidence.py all collects this evidence.'))
evidence.append(('Three-site export',str(len(export))+' documents' if export else 'Awaiting permitted live crawls','Local fixtures are excluded from the public export.'))
pages.append(section('Verification and scaling',table(['Check','Status','Evidence'],evidence)+('<h2>Same 546 URLs at each scale</h2>'+table(['Workers','Seconds','Pages/min'],[(r['workers'],r['seconds'],r['pages_per_minute']) for r in bench])+('<img alt="Measured throughput" src="'+str((art/'benchmark.svg').resolve().as_uri())+'" width="510">' if (art/'benchmark.svg').exists() else '')+f'<p>Measured speedup from one to four workers was {bench[-1]["pages_per_minute"]/bench[0]["pages_per_minute"]:.2f}×. The per-host interval caps request throughput; parsing, database writes and worker polling contribute overhead. These timings alone cannot isolate the bottleneck.</p>' if bench and len(bench)==3 else '<h2>Scaling benchmark pending</h2><p>The runner scales the same worker image to 1, 2 and 4 containers, waits for their heartbeats and verifies the identical 546-URL set each time. It writes timings, pages/minute and a chart only after measuring. Regenerating this report incorporates those results.</p>')))
css="""@page{size:A4;margin:15mm 16mm}*{box-sizing:border-box}body{font:10.3pt/1.42 Arial,sans-serif;color:#183931;margin:0}section{break-after:page}section:last-child{break-after:auto}header{font:8.4pt Arial;letter-spacing:1.5px;color:#546c62;border-bottom:1px solid #9dada7;padding-bottom:7px}h1{font: bold 26pt Georgia,serif;margin:13px 0;color:#133c32}h2{font: bold 14pt Georgia,serif;margin:16px 0 6px}.lead{font:15pt/1.4 Georgia,serif}.note{font-size:9pt;color:#50675d}table{border-collapse:collapse;width:100%;font:9.2pt/1.35 Arial}td,th{text-align:left;padding:7px 8px;vertical-align:top;border-bottom:1px solid #cfdbd5}th{background:#e3eee6}tr{break-inside:avoid}svg{width:100%;height:auto;max-height:300px;display:block;margin:10px 0}p{margin:8px 0}"""
target=out/'phase1-report.html';target.write_text('<!doctype html><meta charset=utf-8><title>Apparel sourcing · Phase 1</title><style>'+css+'</style>'+''.join(pages),encoding='utf-8')
if '--pdf' in sys.argv:
    paths=[shutil.which('chromium'),shutil.which('google-chrome'),os.path.expandvars(r'%ProgramFiles%\Google\Chrome\Application\chrome.exe'),os.path.expandvars(r'%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe')]
    exe=next((path for path in paths if path and Path(path).exists()),None)
    if not exe:sys.exit("Open docs/phase1-report.html and print to PDF with background graphics.")
    with tempfile.TemporaryDirectory() as temp:
        subprocess.run([exe,'--headless','--no-sandbox','--disable-dev-shm-usage','--no-pdf-header-footer','--user-data-dir='+temp,'--print-to-pdf='+str(out/'phase1-report.pdf'),target.as_uri()],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
print(target)
