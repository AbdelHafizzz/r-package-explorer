import { eligiblePackage } from "./chunking.ts";
import { validateGraphCandidates, type GraphCandidates, type GraphCandidateNode, type GraphEdgeType } from "./graph-contract.ts";
export const normalizeGraphText = (s:string) => s.normalize("NFC").trim().replace(/\s+/g," ");
export function splitMetadata(value:string) {
  let depth=0, start=0; const parts:string[]=[];
  for(let i=0;i<value.length;i++) {
    if("([".includes(value[i]))depth++;
    if(")]".includes(value[i]))depth--;
    if(depth<0)throw new Error("Unbalanced metadata");
    if(value[i]==="," && depth===0){parts.push(value.slice(start,i).trim());start=i+1;}
  }
  if(depth)throw new Error("Unbalanced metadata");
  parts.push(value.slice(start).trim());return parts.filter(Boolean);
}
export function exactSpan(content:string,quote:string) {
  const at=content.indexOf(quote); if(at<0 || !quote.trim())throw new Error("Missing supporting text");
  const spanStart=Array.from(content.slice(0,at)).length;
  return {quote,spanStart,spanEnd:spanStart+[...quote].length};
}
export function personLabel(value:string) {
  return normalizeGraphText(value.replace(/<[^>]*>/g,"").replace(/\[[^\]]*\]/g,"")
    .replace(/\([^)]*\)/g,"").replace(/^(Dr\.?|Prof\.?)\s+/i,""));
}
export function personAllowed(name:string) {
  return name.split(/\s+/).length>=2 && !/\b(team|foundation|university|institute|inc|llc|corporation|contributors|authors|project|group|development)\b/i.test(name);
}
export function selectorCandidates(content:string,url:string,fields:Record<string,string>) {
  const parsedName=eligiblePackage(url);
  if(!parsedName || fields.package!==parsedName)throw new Error("Selector and canonical package path disagree");
  const name:string=parsedName;
  const graph:GraphCandidates={nodes:[],edges:[]};
  const observations:Record<string,unknown>={};
  function add(type:GraphCandidateNode["type"],label:string,p:Record<string,string>,edge:GraphEdgeType,ep:Record<string,string>,quote:string) {
    if(quote.length>2000)return;
    const span=exactSpan(content,quote), n=String(graph.nodes.length);
    graph.nodes.push({id:`p${n}`,type:"Package",name,props:{ecosystem:"R",package_name:name},...span},
      {id:`t${n}`,type,name:label,props:p,...span});
    graph.edges.push({type:edge,source:`p${n}`,target:`t${n}`,props:ep,...span});
  }
  for(const field of ["version","license","depends","imports","suggests","author","authors","maintainer"]) {
    const value=fields[field]; if(!value || !content.includes(value))continue;
    if(field==="version") { add("Release",value,{package_key:`R:${name}`,version:value.trim()},"HAS_RELEASE",{},value); observations.observed_release_key=`R:${name}@${value.trim()}`; }
    else if(field==="license")add("License",value,{expression:normalizeGraphText(value).replaceAll("≥",">=")},"LICENSED_UNDER",{},value);
    else if(["depends","imports","suggests"].includes(field)) {
      for(const item of splitMetadata(value)) {
        const match=/^([A-Za-z][A-Za-z0-9.]*)(?:\s*\(([^)]+)\))?$/.exec(item); if(!match)continue;
        if(match[1]==="R") {observations.runtime_constraint=item;continue;}
        const p:Record<string,string>=field==="suggests"?{}:{kind:field};
        if(match[2])p.constraint_raw=normalizeGraphText(match[2]).replaceAll("≥",">=");
        add("Package",match[1],{ecosystem:"R",package_name:match[1]},field==="suggests"?"SUGGESTS":"DEPENDS_ON",p,item);
      }
    } else {
      for(const item of splitMetadata(value)) {
        const label=personLabel(item); if(!personAllowed(label))continue;
        const roles=item.match(/\[([^\]]+)\]/)?.[1].split(",").map(s=>s.trim())||[];
        const p:Record<string,string>={};
        // Email normalization is confined to the explicit maintainer/contact field.
        const email=field==="maintainer"?item.match(/<([^>]+)>/)?.[1].replace(/\s+at\s+/i,"@").trim():undefined;
        if(email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){const [local,domain]=email.split("@");p.email=local+"@"+domain.toLowerCase();}
        const orcid=item.match(/(?:https?:\/\/orcid.org\/)?(\d{4}-\d{4}-\d{4}-\d{3}[\dX])/i)?.[1];
        if(orcid)p.orcid=orcid.toUpperCase();
        if(roles.includes("aut"))add("Person",label,p,"AUTHORED_BY",{role:"aut"},item);
        if(field==="maintainer" || roles.includes("cre"))add("Person",label,p,"MAINTAINED_BY",{},item);
      }
    }
  }
  // A package-only chunk is still a supported mention when its name appears literally.
  if(!graph.nodes.length && content.includes(name))graph.nodes.push({id:"p",type:"Package",name,props:{ecosystem:"R",package_name:name},...exactSpan(content,name)});
  return {graph:validateGraphCandidates(JSON.stringify(graph),content),observations};
}
