import React,{useEffect,useState} from "react";
import {createRoot} from "react-dom/client";
import {AskPanel,GraphPanel} from "./phase2.jsx";
function browserUrl(value){
  const url=new URL(value);
  if(url.origin==="http://catalog:8081")url.hostname="localhost";
  return url.href;
}
async function api(path,data){
  const res=await fetch(path,data===undefined?{}:{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
  const json=await res.json();if(!res.ok)throw Error(json.error||res.statusText);return json;
}
function Block({b}){
  if(b.type==="pre")return <pre><code>{b.text}</code></pre>;
  if(b.type==="table")return <table><tbody>{b.rows.map((r,i)=><tr key={i}>{r.map((v,j)=><td key={j}>{v}</td>)}</tr>)}</tbody></table>;
  if(b.items){const Tag=b.type==="ol"?"ol":"ul";return <Tag>{b.items.map((x,i)=><li key={i}>{x}</li>)}</Tag>;}
  return /^h[1-6]$/.test(b.type)?<h3>{b.text}</h3>:<p>{b.text}</p>;
}
function App(){
  const [user,setUser]=useState(null),[role,setRole]=useState("viewer"),[password,setPassword]=useState(""),[error,setError]=useState("");
  const [health,setHealth]=useState({}),[runs,setRuns]=useState([]),[dead,setDead]=useState([]),[site,setSite]=useState(""),[mode,setMode]=useState("full"),[detail,setDetail]=useState(null);
  const [query,setQuery]=useState(""),[filter,setFilter]=useState(""),[results,setResults]=useState(null),[doc,setDoc]=useState(null),[versions,setVersions]=useState([]),[selected,setSelected]=useState(0);
  const [tab,setTab]=useState("Crawls");
  const [graphNode,setGraphNode]=useState(null);
  function action(f){return async e=>{e?.preventDefault();setError("");try{await f();}catch(e){setError(e.message);}};}
  useEffect(()=>{api("/me").then(setUser).catch(()=>{});},[]);
  useEffect(()=>{
    if(!user)return;
    setSite(user.sites.includes("cran")?"cran":user.sites[0]||"");setFilter(user.sites.includes("cran")?"cran":"");let live=true;
    async function refresh(){try{const [h,r,d]=await Promise.all([api("/health"),api("/crawls"),user.role==="admin"?api("/dlq"):[]]);if(live){setHealth(h);setRuns(r);setDead(d);}}catch(e){if(live)setError(e.message);}}
    refresh();const t=setInterval(refresh,2000);return()=>{live=false;clearInterval(t);};
  },[user]);
  const detailId=detail?.id;
  useEffect(()=>{
    if(!user||!detailId)return;
    let live=true;
    async function refresh(){try{const value=await api("/crawls/"+detailId);if(live)setDetail(value);}catch(e){if(live)setError(e.message);}}
    const timer=setInterval(refresh,2000);
    return()=>{live=false;clearInterval(timer);};
  },[user,detailId]);
  async function search(){setDoc(null);setResults(await api("/search?"+new URLSearchParams({q:query,site:filter})));}
  async function show(id){const [d,v]=await Promise.all([api("/documents/"+id),api("/documents/"+id+"/versions")]);setDoc(d);setVersions(v);setSelected(0);}
  return <><header><strong>R Package Explorer</strong>{user&&<><nav>{["Crawls","Catalog","Ask","Graph"].map(t=><button className={t===tab?"active":""} key={t} onClick={()=>setTab(t)}>{t}</button>)}</nav><button onClick={action(async()=>{await api("/logout",{});sessionStorage.removeItem('askRequest');setUser(null);setDoc(null);setResults(null);setDetail(null);setGraphNode(null);})}>Sign out</button></>}</header>
    <main>{error&&<p role="alert">{error}</p>}{!user?<section className="login"><h1>Sign in</h1><form onSubmit={action(async()=>{await api("/login",{role,password});setPassword("");setUser(await api("/me"));})}><label>Role<select value={role} onChange={e=>setRole(e.target.value)}><option>viewer</option><option>admin</option></select></label><label>Password<input required type="password" value={password} onChange={e=>setPassword(e.target.value)}/></label><button>Sign in</button></form></section>:tab==="Crawls"?<>
    <h1>Crawl dashboard</h1><div className="stats"><p><b>{health.workers??"…"}</b> active workers</p><p><b>{health.queued??"…"}</b> waiting jobs</p></div>
    {user.role==="admin"&&<form onSubmit={action(async()=>{await api("/crawls",{site,mode});setRuns(await api("/crawls"));})}><label>Catalog<select value={site} onChange={e=>setSite(e.target.value)}>{user.sites.map(s=><option key={s}>{s}</option>)}</select></label><label>Crawl type<select value={mode} onChange={e=>setMode(e.target.value)}><option>full</option><option>incremental</option></select></label><button>Start crawl</button></form>}
    <h2>Crawl history</h2>{!runs.length?<p>No crawls yet.</p>:<table><thead><tr>{["Site","Status","Processed","Errors",""].map((v,i)=><th key={i}>{v}</th>)}</tr></thead><tbody>{runs.map(r=><tr key={r.id}><td>{r.site}</td><td>{r.finished_at?"Finished":"Running"}</td><td>{r.total-r.pending} / {r.total}</td><td>{r.errors}</td><td><button onClick={action(async()=>setDetail(await api("/crawls/"+r.id)))}>Details</button></td></tr>)}</tbody></table>}
    {detail&&<section><h3>{detail.site} · Crawl details</h3><p>{detail.id}</p>{detail.issues.length?detail.issues.map(i=><p key={i.url}>{i.url} — {i.error}</p>):<p>No recorded errors.</p>}</section>}
    {user.role==="admin"&&<><h2>Failed jobs</h2>{dead.length?dead.map(j=><p key={j.id}>{j.url} · {j.attempts} attempts · {j.error} <button onClick={action(async()=>{await api("/dlq/"+j.id+"/retry",{});setDead(await api("/dlq"));})}>Retry</button></p>):<p>No jobs awaiting retry.</p>}</>}</>:tab==="Ask"?<AskPanel api={api} onExplore={id=>{setGraphNode(id);setTab('Graph');}}/>:tab==="Graph"?<GraphPanel api={api} initialNode={graphNode}/>:<>
    <h1>Package search</h1><form onSubmit={action(search)}><label>Keywords<input required value={query} onChange={e=>setQuery(e.target.value)} placeholder="e.g. a11yShiny or regression"/></label><label>Site<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="">All sites</option>{user.sites.map(s=><option key={s}>{s}</option>)}</select></label><button>Search</button></form>
    {doc?<article><button onClick={()=>setDoc(null)}>Back to results</button><h2>{doc.title}</h2><a href={browserUrl(doc.url)} rel="noreferrer" target="_blank">{browserUrl(doc.url)}</a><label>Version history<select value={selected} onChange={e=>setSelected(Number(e.target.value))}>{versions.map((v,i)=><option key={v.version} value={i}>Version {v.version} · {new Date(v.created_at).toLocaleString()}</option>)}</select></label>
    <dl>{Object.entries(versions[selected].fields).map(([k,v])=><React.Fragment key={k}><dt>{k}</dt><dd>{v}</dd></React.Fragment>)}</dl>{versions[selected].blocks.map((b,i)=><Block key={i} b={b}/>)}</article>:results&&<section><h2>Results</h2>{results.length?results.map(r=><article key={r.id}><small>{r.site}</small><h3><button onClick={action(()=>show(r.id))}>{r.title}</button></h3><p>{r.snippet.split(/(\[\[.*?\]\])/g).map((s,i)=>s.startsWith("[[")?<mark key={i}>{s.slice(2,-2)}</mark>:s)}</p></article>):<p>No matching documents.</p>}</section>}</>}</main></>;
}
createRoot(document.getElementById("root")).render(<App/>);
