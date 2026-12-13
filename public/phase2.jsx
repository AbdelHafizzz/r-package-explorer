import React,{useEffect,useRef,useState} from "react";
const sourceSites=["cran","rdrr","metacran"];
function safeUrl(value){try{const u=new URL(value);return /^https?:$/.test(u.protocol)?u.href:undefined;}catch{return undefined;}}
function Source({proof}){return <div className="source-proof"><a href={safeUrl(proof.sourceUrl)} target="_blank" rel="noreferrer">{proof.sourceUrl}</a><blockquote>{proof.quote}</blockquote><small>{proof.site} · Document version {proof.documentVersion}</small></div>;}
function Coverage({value}){if(!value)return null;return <p className="coverage">{!value.available?"The graph is not available for these sources yet.":value.scopeLimited||value.incomplete?"Graph coverage is partial. Missing relationships are unknown, not proof that a relationship does not exist.":"Showing relationships supported by current sources."}{value.pending>0&&" Some sources are still being prepared."}</p>;}
function SiteSelect({value,onChange}){return <label>Sources<select value={value} onChange={e=>onChange(e.target.value)}><option value="">All sites</option>{sourceSites.map(s=><option key={s} value={s}>{s.toUpperCase()}</option>)}</select></label>;}
export function GraphView({graph,onNode}) {
  const [edgeId,setEdgeId]=useState(null);
  useEffect(()=>setEdgeId(null),[graph]);
  if(!graph)return null;
  const edge=graph.edges.find(e=>e.id===edgeId),nodes=graph.nodes.slice(0,24);
  const positions=new Map(nodes.map((n,i)=>[n.id,{x:360+260*Math.cos(i*2*Math.PI/nodes.length),y:220+155*Math.sin(i*2*Math.PI/nodes.length)}]));
  const name=id=>graph.nodes.find(n=>n.id===id)?.name||id;
  return <section className="graph-view" aria-label="Graph neighborhood"><Coverage value={graph.coverage}/>
    {graph.truncated&&<p role="status">This is a bounded selection of relationships, not a complete list.</p>}
    {!graph.nodes.length?<p>No matching current graph evidence.</p>:<>
      <svg viewBox="0 0 720 440" role="img" aria-label="Relationship diagram; use the node and relationship buttons below to explore">
        {graph.edges.map(e=>{const a=positions.get(e.source),b=positions.get(e.target);return a&&b?<line key={e.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className={e.id===edgeId?"selected-edge":""}/>:null;})}
        {nodes.map(n=>{const p=positions.get(n.id);return <g key={n.id} transform={`translate(${p.x},${p.y})`}><circle r="19" className={graph.seeds.includes(n.id)?"seed":""}/><text y="36" textAnchor="middle">{n.name.length>21?n.name.slice(0,19)+"…":n.name}</text><title>{n.type}: {n.name}</title></g>;})}
      </svg>
      {graph.nodes.length>24&&<p>Diagram shows 24 nodes. All returned nodes are available below.</p>}
      <h3>Explore a node</h3><div className="node-list">{graph.nodes.map(n=><button key={n.id} onClick={()=>onNode?.(n.id)} disabled={!onNode} title={n.canonicalKey}>{n.name} <small>{n.type}</small></button>)}</div>
      <h3>Relationships</h3>{graph.edges.length?<ul className="edge-list">{graph.edges.map(e=><li key={e.id}><button aria-pressed={edgeId===e.id} onClick={()=>setEdgeId(e.id)}>{name(e.source)} → {e.type.replaceAll("_"," ").toLowerCase()} → {name(e.target)}</button></li>)}</ul>:<p>No relationships in the selected depth and sources.</p>}
      {edge&&<section className="edge-evidence" aria-label="Relationship evidence"><h3>Supporting sources</h3><p>{name(edge.source)} → {edge.type} → {name(edge.target)}</p>{Object.entries(edge.props).map(([k,v])=><p key={k}>{k.replaceAll("_"," ")}: {v}</p>)}{edge.evidence.map(p=><Source key={p.id} proof={p}/>)}</section>}
    </>}
  </section>;
}
const stages={queued:"Waiting to begin",indexing_pending:"Preparing sources",embedding:"Finding evidence",generating:"Writing an answer",validating:"Checking citations",succeeded:"Answer ready",failed:"Unable to complete the answer",stale:"Sources changed. Ask again for a current answer."};
export function AskPanel({api,onExplore}) {
  const [question,setQuestion]=useState(""),[mode,setMode]=useState("rag"),[site,setSite]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const [id,setId]=useState(()=>sessionStorage.getItem("askRequest")||""),[request,setRequest]=useState(null),[coverage,setCoverage]=useState(null);
  useEffect(()=>{let live=true;api('/graph/status'+(site?'?site='+site:'')).then(r=>{if(live)setCoverage(r.coverage);}).catch(()=>{if(live)setCoverage(null);});return()=>{live=false;};},[site,api]);
  useEffect(()=>{
    if(!id)return;let live=true,timer;
    async function poll(){try{const r=await api('/rag/requests/'+id);if(!live)return;setRequest(r);setError("");
      if(!['failed','stale'].includes(r.status))timer=setTimeout(poll,r.status==='succeeded'?10000:1200);
    }catch(e){if(live){setRequest(null);setError(e.message);timer=setTimeout(poll,5000);}}}
    poll();return()=>{live=false;clearTimeout(timer);};
  },[id,api]);
  async function submit(e){e?.preventDefault();setBusy(true);setError("");setRequest(null);setId("");
    try{const r=await api('/ask',{question,mode,sites:site?[site]:sourceSites});sessionStorage.setItem('askRequest',r.id);setId(r.id);}
    catch(e){setError(e.message);}finally{setBusy(false);}}
  const result=request?.result;
  return <div className="phase2"><h1>Ask the sources</h1><p>Ask a question about the stored R package pages. Follow each citation back to its supporting text.</p>
    <form onSubmit={submit}><label className="question-label">Question<textarea aria-label="Question" required maxLength={1500} rows={3} value={question} onChange={e=>setQuestion(e.target.value)} placeholder="Which functions are provided by packages that abctools depends on?"/></label>
      <label>Answer mode<select value={mode} onChange={e=>setMode(e.target.value)}><option value="rag">RAG — search sources</option><option value="graph">GraphRAG — follow relationships</option></select></label><SiteSelect value={site} onChange={setSite}/><button disabled={busy||mode==='graph'&&coverage?.available===false}>{busy?'Submitting…':'Ask question'}</button></form>
    {mode==='graph'&&<Coverage value={coverage}/>} {error&&<p role="alert">{error}</p>}
    {request&&<section aria-label="Answer"><p role="status" aria-live="polite">{stages[request.status]||request.status}</p><h2>{request.question}</h2><small>{request.mode==='graph'?'GraphRAG':'RAG'} · {request.sites.join(', ')}</small>
      {['failed','stale'].includes(request.status)&&<><p>{request.error}</p><button onClick={()=>{setQuestion(request.question);setMode(request.mode);setSite(request.sites.length===1?request.sites[0]:'');}}>Use this question again</button></>}
      {result&&<>{result.refused?<p>{result.answer}</p>:<div className="answer-claims">{result.claims.map(claim=><p key={claim.id}>{claim.text} {claim.citations.map(c=><a key={c.id} href={'#citation-'+c.id} className="citation-link">[{result.citations.findIndex(x=>x.id===c.id)+1}]</a>)}</p>)}</div>}
        {result.citations.length>0&&<><h3>Sources</h3><ol className="citation-list">{result.citations.map(c=><li key={c.id} id={'citation-'+c.id}><Source proof={c}/></li>)}</ol></>}
        {result.subgraph&&<details><summary>Inspect the relationships used</summary><GraphView graph={result.subgraph} onNode={onExplore}/></details>}
      </>}
    </section>}
  </div>;
}
export function GraphPanel({api,initialNode,onNode}) {
  const [query,setQuery]=useState(""),[site,setSite]=useState(""),[depth,setDepth]=useState(2),[nodes,setNodes]=useState([]),[graph,setGraph]=useState(null),[error,setError]=useState(""),[busy,setBusy]=useState(false);
  const sequence=useRef(0),selected=useRef(initialNode);
  async function load(id,background=false){const run=++sequence.current;selected.current=id;if(!background){setBusy(true);setGraph(null);}setError("");
    try{const data=await api('/graph/nodes/'+id+'/neighbors?'+new URLSearchParams({depth:String(depth),...(site?{site}:{})}));if(run===sequence.current)setGraph(old=>background&&old?.coverage?.signature===data.coverage?.signature?old:data);}
    catch(e){if(run===sequence.current){setGraph(null);setError(e.message);}}finally{if(run===sequence.current)setBusy(false);}}
  useEffect(()=>{if(initialNode)load(initialNode);return()=>{sequence.current++;};},[initialNode]);
  useEffect(()=>{setNodes([]);if(selected.current)load(selected.current);},[site,depth]);
  useEffect(()=>{const timer=setInterval(()=>{if(selected.current)load(selected.current,true);},15000);return()=>clearInterval(timer);},[site,depth,api]);
  async function search(e){e.preventDefault();const run=++sequence.current;setBusy(true);setGraph(null);setError("");selected.current=null;
    try{const data=await api('/graph/nodes?'+new URLSearchParams({q:query,...(site?{site}:{})}));if(run===sequence.current)setNodes(data.nodes);}
    catch(e){if(run===sequence.current)setError(e.message);}finally{if(run===sequence.current)setBusy(false);}}
  return <div className="phase2"><h1>Explore relationships</h1><p>Find a package, person, license or function, then inspect the evidence behind its connections.</p>
    <form onSubmit={search}><label>Find a node<input value={query} maxLength={200} onChange={e=>setQuery(e.target.value)} placeholder="e.g. abctools"/></label><SiteSelect value={site} onChange={setSite}/><label>Depth<select value={depth} onChange={e=>setDepth(Number(e.target.value))}>{[1,2,3,4,5,6].map(n=><option key={n}>{n}</option>)}</select></label><button disabled={busy}>Find nodes</button></form>
    {error&&<p role="alert">{error}</p>}{busy&&<p role="status">Loading current relationships…</p>}
    <div className="node-list" aria-label="Node search results">{nodes.map(n=><button key={n.id} onClick={()=>{onNode?.(n.id);load(n.id);}}>{n.name} <small>{n.type}</small></button>)}</div>
    {!busy&&!nodes.length&&!graph&&<p>Search for a node to begin. No matching results are shown yet.</p>}
    <GraphView graph={graph} onNode={load}/>
  </div>;
}
