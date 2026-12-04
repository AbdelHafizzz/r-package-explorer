"""Run from the project root with Python 3 and Docker Compose."""
from pathlib import Path
import csv, html, json, os, subprocess, sys, time, urllib.request, urllib.error, uuid
ROOT=Path(__file__).resolve().parents[1]
os.chdir(ROOT)
OUT=ROOT/"artifacts"
OUT.mkdir(exist_ok=True)
BASE=os.getenv("APP_URL","http://127.0.0.1:3000")
TOKEN=""
def compose(*args):
    return subprocess.check_output(["docker","compose",*args],text=True).strip()
def sql(query):
    return compose("exec","-T","db","sh","-c",'exec psql -X -v ON_ERROR_STOP=1 -At -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "$1"',"psql",query)
def api(path,data=None,token=None):
    req=urllib.request.Request(BASE+path,data=None if data is None else json.dumps(data).encode(),headers={"Content-Type":"application/json","Authorization":"Bearer "+(TOKEN if token is None else token)})
    with urllib.request.urlopen(req,timeout=30) as r:return json.load(r)
def ensure(ok,note):
    if not ok:raise RuntimeError(note)
def until(function,seconds,note):
    deadline=time.monotonic()+seconds
    while time.monotonic()<deadline:
        value=function()
        if value:return value
        time.sleep(1)
    raise RuntimeError(note)
def ready():
    try:return api("/health").get("status")=="ok"
    except (OSError,ValueError):return False
def login(role):
    password=compose("exec","-T","api","cat","/run/app-secrets/"+role)
    return api("/login",{"role":role,"password":password})["token"]
def wait_workers(n):
    until(lambda:api("/health")["workers"]==n,90,"Wrong worker heartbeat count")
def crawl(site,limit,depth=35,mode="full"):
    run=api("/crawls",{"site":site,"maxPages":limit,"maxDepth":depth,"mode":mode})["id"]
    print(f"Started {site}: {run}, page budget {limit}",flush=True)
    last_log=0
    def finished():
        nonlocal last_log
        state=api("/crawls/"+run)
        if time.monotonic()-last_log>=30:
            print(f"{site}: {state['total']-state['pending']}/{state['total']} processed, {state['errors']} errors",flush=True)
            last_log=time.monotonic()
        return state if state["finished_at"] else None
    return until(finished,14400,"Crawl timed out: "+run)
def save(name,value):
    (OUT/name).write_text(json.dumps(value,indent=2,ensure_ascii=False),encoding="utf-8")
def smoke():
    viewer=login("viewer")
    for path,data,token,code in [("/documents",None,"",401),("/crawls",{"site":"local-catalog"},viewer,403),("/dlq",None,viewer,403)]:
        try:api(path,data,token)
        except urllib.error.HTTPError as e:ensure(e.code==code,"Wrong role status")
        else:raise RuntimeError("Missing role protection")
    catalog=crawl("local-catalog",10)
    rendered=crawl("local-rendered",1)
    ensure(catalog["saved"]==10 and rendered["saved"]==1,"Unexpected saved page counts")
    hits=api("/search?q=regression&site=local-rendered",token=viewer)
    hit=next((h for h in hits if h["title"]=="Rendered package"),None)
    ensure(hit is not None,"Rendered page not searchable")
    doc=api("/documents/"+str(hit["id"]),token=viewer)
    ensure(any(b.get("type")=="h1" and b.get("text")=="Rendered regression package" for b in doc["blocks"]),"Missing browser-rendered heading")
    ensure(any(b.get("type")=="p" and b.get("text")=="Tools for regression analysis." for b in doc["blocks"]),"Missing browser-rendered text")
    ensure("<main" in api("/pages/"+str(doc["latest_fetch"])+"/raw",token=viewer)["raw_html"],"Missing raw page")
    save("smoke.json",{"static":catalog,"rendered":rendered,"roles":"401 and 403 verified","rendered_id":doc["id"]})
    print("Verified static and JS crawls, search, raw data and authorization.",flush=True)
def failures():
    result=crawl("local-failures",10)
    ensure(result["errors"]==2,"Expected timeout and permanent HTTP failure")
    items=[j for j in api("/dlq") if j["run_id"]==result["id"]]
    ensure(len(items)==2 and all(j["attempts"]==3 for j in items),"Expected two DLQ entries after three attempts")
    raw=compose("logs","--no-color","catalog")
    # Use the exact per-run query string from this crawl to exclude other tests.
    url=sql("SELECT url FROM frontier WHERE run_id='"+result["id"]+"' AND url LIKE '%/throttle?%'")
    from datetime import datetime
    from urllib.parse import urlsplit
    suffix=urlsplit(url).path+"?"+urlsplit(url).query
    arrivals=[datetime.fromisoformat(line.split(" | ")[-1].strip().split()[0].replace("Z","+00:00")) for line in raw.splitlines() if line.rstrip().endswith("GET "+suffix)]
    ensure(len(arrivals)>=2,"Could not find both origin timestamps")
    gap=(arrivals[-1]-arrivals[0]).total_seconds()
    ensure(gap>=2.99,"Retry arrived before Retry-After")
    permanent=next(j for j in items if j["url"].endswith("/unavailable"))
    new_id=api("/dlq/"+permanent["id"]+"/retry",{})["id"]
    def redriven():
        return next((j for j in api("/dlq") if j["id"]==new_id and j["attempts"]==3),None)
    retried=until(redriven,160,"Admin redrive did not return the permanent failure to the DLQ")
    save("failures.json",{"crawl":result,"dead_letters":items,"retry_after_seconds":gap,"admin_redrive":retried})
    print("Verified timeout, permanent 503 and Retry-After:",round(gap,2),"seconds.",flush=True)
def crash():
    # Scope the kill to a verified worker container in this Compose project.
    ids=compose("ps","-q","worker").splitlines()
    ensure(len(ids)==2,"Crash test requires exactly two running workers")
    run=api("/crawls",{"site":"local-crash","mode":"full","maxPages":1,"maxDepth":0})["id"]
    job=str(uuid.UUID(sql("SELECT job_id FROM frontier WHERE run_id='"+run+"'")))
    def holder():
        logs=compose("logs","--no-color","--since","2m","worker")
        for line in logs.splitlines():
            if job in line and "Committed before acknowledgement" in line:
                candidate=line.split()[-1]
                found=[full for full in ids if full.startswith(candidate)]
                if len(found)==1:return found[0]
    killed=until(holder,35,"Did not find active worker before acknowledgement")
    subprocess.run(["docker","kill",killed],check=True,capture_output=True)
    survivor=next(x for x in ids if x!=killed)
    def success():
        return sql("SELECT state FROM pgboss.job WHERE name='crawl-page' AND id='"+job+"'")=="completed"
    try:
        until(success,220,"Job did not recover")
        count=int(sql("SELECT count(*) FROM page_fetches WHERE job_id='"+job+"'"))
        attempts=int(sql("SELECT retry_count FROM pgboss.job WHERE name='crawl-page' AND id='"+job+"'"))
        survivor_logs=subprocess.check_output(["docker","logs",survivor],stderr=subprocess.STDOUT,text=True)
        ensure(count==1 and attempts>=1 and job in survivor_logs,"Expected distinct survivor to finish one durable write")
        save("crash.json",{"job":job,"killed_worker":killed[:12],"surviving_worker":survivor[:12],"retries":attempts,"saved_rows":count})
        print("Crash recovered with one row:",job,flush=True)
    finally:compose("up","-d","--scale","worker=2","worker")
def versioning():
    path=ROOT/"test-site"/"revision.txt"
    old=path.read_bytes()
    try:
        # Only product 1 is evaluated; the fixture and its bind mount are shared.
        crawl("local-versions",1)
        docid=sql("SELECT id FROM pages WHERE url='http://catalog:8081/products/1?version-demo=1'")
        ensure(docid.isdigit(),"Missing version fixture")
        def versions():return api("/documents/"+docid+"/versions")
        initial=len(versions());path.write_text("test-"+uuid.uuid4().hex[:8])
        crawl("local-versions",1,mode="incremental");changed=len(versions())
        crawl("local-versions",1,mode="incremental");stable=len(versions())
        path.write_text("removed");crawl("local-versions",1,mode="incremental")
        ensure(api("/documents/"+docid)["removed"] and changed==initial+1 and stable==changed,"Version/removal mismatch")
        save("versions.json",{"id":docid,"before":initial,"changed":changed,"unchanged":stable,"removed":True})
    finally:path.write_bytes(old)
    crawl("local-versions",1,mode="incremental")
    print("Verified version history, conditional re-crawl, and removal.",flush=True)
def benchmark():
    data=[];expected=None
    warm=crawl("local-catalog",546)
    ensure(warm["saved"]==546,"Warm-up did not cover the benchmark set")
    try:
        for n in [1,2,4]:
            compose("up","-d","--scale","worker="+str(n),"worker");wait_workers(n)
            start=time.monotonic();r=crawl("local-catalog",546);duration=time.monotonic()-start
            urls=sql("SELECT url FROM frontier WHERE run_id='"+r["id"]+"' AND state='saved' ORDER BY url").splitlines()
            ensure(len(urls)==546 and (expected is None or urls==expected),"Benchmark set differs")
            expected=urls
            data.append({"workers":n,"pages":len(urls),"seconds":round(duration,3),"pages_per_minute":round(len(urls)*60/duration,2),"run":r["id"]})
            save("benchmark.json",data);print(data[-1],flush=True)
    finally:compose("up","-d","--scale","worker=2","worker")
    with (OUT/"benchmark.csv").open("w",newline="") as f:
        w=csv.DictWriter(f,fieldnames=list(data[0]));w.writeheader();w.writerows(data)
    maximum=max(r["pages_per_minute"] for r in data)
    bars="".join(f'<text x="8" y="{46+i*65}">{r["workers"]} worker(s)</text><rect x="112" y="{25+i*65}" width="{390*r["pages_per_minute"]/maximum}" height="28" fill="#297463"/><text x="112" y="{71+i*65}">{r["pages"]} pages in {r["seconds"]}s · {r["pages_per_minute"]} pages/min</text>' for i,r in enumerate(data))
    (OUT/"benchmark.svg").write_text('<svg xmlns="http://www.w3.org/2000/svg" width="650" height="218" style="font:16px sans-serif">'+bars+'</svg>',encoding="utf-8")
def public_crawls():
    configured=api("/me")["sites"]
    for name in ["cran","rdrr","metacran"]:
        ensure(name in configured,"Enable config/sites.software.json before public-crawls")
        r=crawl(name,520 if name=="metacran" else 180,65)
        count=int(sql("SELECT count(*) FROM pages WHERE site='"+name+"' AND removed=false"))
        r["cleaned_documents"]=count
        save("public-"+name+".json",r)
        print(name,count,"cleaned documents;",r["saved"],"processed URLs;",r["errors"],"reported errors",flush=True)
        ensure(count>=100,f"{name}: only {count} cleaned documents; inspect extraction and discovery before submitting")
        if name=="rdrr":
            rendered=int(sql("SELECT count(*) FROM page_fetches f JOIN frontier t ON t.job_id=f.job_id WHERE t.run_id='"+r['id']+"' AND f.rendered_html IS NOT NULL"))
            ensure(rendered>0,"Site B has no saved browser-rendered document")
        if name=="metacran":
            ensure(r['saved']>=500,"Site C did not successfully process 500 pages")
def export_sites():
    names=sys.argv[2:] or ["cran","rdrr","metacran"];ensure(len(set(names))==3 and all(not n.startswith("local-") for n in names),"Supply three distinct public site IDs")
    from urllib.parse import urlencode
    records=[]
    for name in names:
        page=1;count=0
        while True:
            docs=api("/documents?"+urlencode({"site":name,"page":page,"size":100}))
            if not docs:break
            for doc in docs:
                doc["versions"]=api("/documents/"+str(doc["id"])+"/versions");records.append(doc)
            count+=len(docs);page+=1
        ensure(count>=100,f"{name}: only {count} documents")
    if not any(len(d["versions"])>1 for d in records):
        # The brief expressly allows edited copies for version evidence. Keep the
        # companion fixture separate from the 100-per-public-site sample.
        version_id=sql("SELECT id FROM pages WHERE site='local-versions' AND version>1 LIMIT 1")
        ensure(version_id.isdigit(),"Run the controlled versioning demo or obtain a changed public page")
        companion=api("/documents/"+version_id)
        companion["versions"]=api("/documents/"+version_id+"/versions")
        save("version-history-companion.json",companion)
    save("public-documents.json",records);print("Exported",len(records),"public documents")
if __name__=="__main__":
    command=sys.argv[1] if len(sys.argv)>1 else "smoke"
    until(ready,120,"API did not become healthy");TOKEN=login("admin")
    actions={"smoke":smoke,"failures":failures,"crash":crash,"versions":versioning,"benchmark":benchmark,"export":export_sites,"public-crawls":public_crawls}
    if command=="all":
        for name in ("smoke","crash","failures","versions","benchmark"):actions[name]()
    else:actions[command]()
