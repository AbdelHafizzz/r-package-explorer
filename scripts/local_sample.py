"""Extract the controlled catalog to a labeled sample without a database."""
import hashlib,json,os,subprocess,sys,tempfile,time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.request import urlopen,Request
from urllib.error import HTTPError
from datetime import datetime,timezone
from shutil import copytree
sys.path.insert(0,str(Path(__file__).resolve().parent))
from extract import extract
ROOT=Path(__file__).resolve().parents[1]
if __name__=="__main__":
    with tempfile.TemporaryDirectory() as folder:
        source=Path(folder)/"test-site";copytree(ROOT/"test-site",source)
        # Only the temporary copy changes.
        (source/"revision.txt").write_text("1")
        p=subprocess.Popen(["node",str(source/"server.mts")],cwd=ROOT,env={**os.environ,"PORT":"0"},stdout=subprocess.PIPE,text=True)
        # The server prints its actual bound port for ephemeral local tests.
        try:
            port=int(p.stdout.readline().split()[-1])
            import threading
            threading.Thread(target=lambda:list(p.stdout),daemon=True).start()
            base=f"http://127.0.0.1:{port}"
            def doc(path,version=1):
                with urlopen(base+path,timeout=5) as r:
                    data=extract(r.read().decode(),base+path); stamp=datetime.now(timezone.utc).isoformat()
                content=json.dumps([data[k] for k in ("title","blocks","fields","links")],ensure_ascii=False,separators=(",",":"))
                return {"site":"local-catalog","url":"http://catalog:8081"+path,"version":version,
                        "fetched_at":stamp,"content_hash":hashlib.sha256(content.encode()).hexdigest(),**data}
            page="/catalog?page=1";seen=set();listings=0;paths=[]
            while page:
                from urllib.parse import urlsplit
                links=doc(page)["links"];listings+=1;page=None
                for link in links:
                    u=urlsplit(link["target"])
                    if u.path.startswith("/products/") and u.path not in seen:paths.append(u.path);seen.add(u.path)
                    if link["text"]=="Next page":page=u.path+"?"+u.query
            with ThreadPoolExecutor(max_workers=4) as ex:records=list(ex.map(doc,paths))
            assert len(records)==520 and listings==26
            (source/"revision.txt").write_text("2");second=doc("/products/1",2)
            assert records[0]["content_hash"]!=second["content_hash"]
            with urlopen(base+"/products/1") as r: etag=r.headers["ETag"]
            try:urlopen(Request(base+"/products/1",headers={"If-None-Match":etag}))
            except HTTPError as e:assert e.code==304
            else:raise RuntimeError("Conditional request did not return 304")
            (source/"revision.txt").write_text("removed")
            try:urlopen(base+"/products/1")
            except HTTPError as e:assert e.code==410
            else:raise RuntimeError("Removed page did not return 410")
            for item in records:item['id']=item['url'].rsplit('/',1)[1]
            export={"origin":"Synthetic local HTTP test catalog; independent extraction sample; not public-site data or PostgreSQL evidence.",
                    "unique_products":len(records),"listing_pages":listings,"documents":records,"additional_version":second}
            (ROOT/"samples"/"local-catalog.json").write_text(json.dumps(export,ensure_ascii=False,indent=2),encoding="utf-8")
            print("Exported 520 products and one changed revision. HTTP validators returned 304 and 410 as expected.")
        finally:p.terminate();p.wait()
