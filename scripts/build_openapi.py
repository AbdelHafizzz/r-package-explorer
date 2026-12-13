import json
from pathlib import Path
p={}
phase2_paths = {k:v for k,v in json.loads(Path("docs/openapi.json").read_text()).get("paths",{}).items()
                if k.startswith(("/phase2/", "/rag/", "/graph/")) or k in ("/ask", "/search/hybrid")}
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
ask=p["/ask"]["post"]
ask["description"]="Access: viewer or admin. Queues a RAG or GraphRAG answer without inference in the API. Poll the returned statusUrl. Graph mode requires an active graph index and returns its used subgraph, source proofs, coverage and truncation."
props=ask["requestBody"]["content"]["application/json"]["schema"]["properties"]
props["mode"]={"type":"string","enum":["rag","graph"],"default":"rag"}
props["depth"]={"type":"integer","minimum":1,"maximum":6,"default":2,"description":"Graph traversal depth; used in graph mode."}
node_schema={"type":"object","required":["id","type","name","canonicalKey"],"properties":{k:{"type":"string"} for k in ["id","type","name","canonicalKey"]}}
proof_schema={"type":"object","required":["id","chunkId","sourceUrl","site","documentVersion","quote","spanStart","spanEnd"],"properties":{
    **{k:{"type":"string"} for k in ["id","chunkId","sourceUrl","site","quote"]},
    **{k:{"type":"integer"} for k in ["documentVersion","spanStart","spanEnd"]}}}
coverage_schema={"type":"object","description":"Coverage of the selected current graph; missing edges are unknown.","properties":{
    **{k:{"type":"boolean"} for k in ["available","scopeLimited"]},**{k:{"type":"integer"} for k in ["chunks","pending","incomplete"]},"signature":{"type":"string"}}}
edge_schema={"type":"object","required":["id","type","source","target","props","depth","evidence"],"properties":{
    **{k:{"type":"string"} for k in ["id","type","source","target"]},"props":{"type":"object"},"depth":{"type":"integer"},"evidence":{"type":"array","items":proof_schema,"maxItems":3}}}
for path,summary in [("/graph/status","Current graph availability and coverage"),("/graph/nodes","Search current graph nodes by name, key or alias"),("/graph/nodes/{id}/neighbors","Bounded current graph neighborhood with evidence")]:
    params=[("site","query","string"),("configHash","query","string")]
    if path.endswith("neighbors"):params=[*idp,*params,("depth","query","integer")]
    elif path.endswith("nodes"):params += [("q","query","string"),("limit","query","integer")]
    op(path,"get",summary,params)
    spec=p[path]["get"]
    spec["description"]="Access: viewer or admin. No model calls. Site and configuration filters apply to current evidence. Neighborhood limits: depth 1-6, 2000 candidate edges, 40 incident edges per level, 3 proofs per edge; truncation is explicit. Search query <=200 characters, limit 1-30 (default 20)."
    spec["responses"]["400"]={"description":"Invalid scope, depth, node ID or search input"}
    spec["responses"]["404"]={"description":"Node has no current evidence in this scope"}
    output={"configHash":{"type":"string"},"coverage":coverage_schema}
    if not path.endswith("status"):output["nodes"]={"type":"array","items":node_schema}
    if path.endswith("neighbors"):
        output.update(edges={"type":"array","items":edge_schema,"maxItems":240},depth={"type":"integer"},truncated={"type":"boolean"},seeds={"type":"array","items":{"type":"string"}},direction={"type":"string"})
    spec["responses"]["200"]["content"]["application/json"]["schema"]={"type":"object","properties":output}
    for param in spec.get("parameters",[]):
        if param["name"]=="q":param["required"]=False
        if param["name"]=="depth":param["schema"].update(minimum=1,maximum=6,default=2)
        if param["name"]=="limit":param["schema"].update(minimum=1,maximum=30,default=20)
Path("docs/openapi.json").write_text(json.dumps({"openapi":"3.0.3","info":{"title":"R Package Explorer","version":"1.0.0"},"components":{"securitySchemes":{"bearer":{"type":"http","scheme":"bearer"},"session":{"type":"apiKey","in":"cookie","name":"session"}}},"security":[{"bearer":[]},{"session":[]}],"paths":p},indent=2))
