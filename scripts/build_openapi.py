import json
from pathlib import Path
p={}
phase2_paths = {k:v for k,v in json.loads(Path("docs/openapi.json").read_text()).get("paths",{}).items()
                if k.startswith(("/phase2/", "/rag/")) or k in ("/ask", "/search/hybrid")}
def op(path,method,summary,params=(),body=None,role="viewer",response="object",status="200"):
    spec={"summary":summary,"description":"Access: "+role,"responses":{status:{"description":"Success","content":{"application/json":{"schema":{"type":response,**({"items":{"type":"object"}} if response=="array" else {})}}}}}}
    if role=="public":spec["security"]=[]
    else:spec["responses"].update({"401":{"description":"Login required"},"403":{"description":"Insufficient role"}})
    if params:spec["parameters"]=[{"name":k,"in":where,"required":where=="path" or k=="q","schema":{"type":typ}} for k,where,typ in params]
    if body:spec["requestBody"]={"required":True,"content":{"application/json":{"schema":body}}}
    p.setdefault(path,{})[method]=spec
idp=[("id","path","string")]
pagination=[("site","query","string"),("page","query","integer"),("size","query","integer")]
op("/health","get","Queue length, API health and active workers",role="public")
op("/login","post","Authenticate and issue an eight-hour session",body={"type":"object","required":["role","password"],"properties":{"role":{"enum":["admin","viewer"]},"password":{"type":"string","format":"password"}}},role="public")
op("/logout","post","End current session");op("/me","get","Current role and configured catalog IDs")
op("/crawls","get","Crawl history",response="array")
op("/crawls","post","Start full or incremental crawl",body={"type":"object","required":["site"],"properties":{"site":{"type":"string"},"mode":{"enum":["full","incremental"]},"maxPages":{"type":"integer","minimum":1,"maximum":2000},"maxDepth":{"type":"integer","minimum":0,"maximum":100}}},role="admin",status="201")
op("/crawls/{id}","get","Progress and URL-level errors",idp)
op("/pages/{id}/raw","get","Original response HTML, rendered HTML when applicable, HTTP status and time. ID is a fetch ID.",idp)
op("/documents","get","Filter and paginate current documents",pagination,response="array")
op("/documents/{id}","get","Structured document and outgoing links",idp)
op("/documents/{id}/versions","get","All revisions newest first",idp,response="array")
op("/search","get","Indexed keyword search with marked snippets",[("q","query","string"),*pagination],response="array")
op("/dlq","get","Outstanding dead letters with errors and attempts",role="admin",response="array")
op("/dlq/{id}/retry","post","Redrive a dead letter once",idp,role="admin",status="201")
p.update(phase2_paths)
Path("docs/openapi.json").write_text(json.dumps({"openapi":"3.0.3","info":{"title":"R Package Explorer","version":"1.0.0"},"components":{"securitySchemes":{"bearer":{"type":"http","scheme":"bearer"},"session":{"type":"apiKey","in":"cookie","name":"session"}}},"security":[{"bearer":[]},{"session":[]}],"paths":p},indent=2))
