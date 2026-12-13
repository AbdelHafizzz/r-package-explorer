// Candidate validation only. Identity resolution and persistence must run after this boundary.
export const ontologyVersion = "1.0.0";
export const graphNodeTypes = ["Package", "Release", "Person", "License", "Topic", "Function"] as const;
export type GraphNodeType = typeof graphNodeTypes[number];
export const graphEndpoints = {
  DEPENDS_ON: "Package", SUGGESTS: "Package", HAS_RELEASE: "Release",
  AUTHORED_BY: "Person", MAINTAINED_BY: "Person", LICENSED_UNDER: "License",
  COVERS: "Topic", PROVIDES_FUNCTION: "Function"
} as const;
export type GraphEdgeType = keyof typeof graphEndpoints;
type Span = { quote: string; spanStart: number; spanEnd: number };
export type GraphCandidateNode = Span & { id: string; type: GraphNodeType; name: string; props: Record<string,string> };
export type GraphCandidateEdge = Span & { type: GraphEdgeType; source: string; target: string; props: Record<string,string> };
export type GraphCandidates = { nodes: GraphCandidateNode[]; edges: GraphCandidateEdge[] };

function object(value: unknown): Record<string,unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected graph object");
  return value as Record<string,unknown>;
}
function keys(value: Record<string,unknown>, allowed: string[], required = allowed) {
  if (Object.keys(value).some(k => !allowed.includes(k)) || required.some(k => !Object.hasOwn(value,k))) {
    throw new Error("Unknown or missing graph property");
  }
}
function string(value: unknown, max = 500): string {
  if (typeof value !== "string" || !value.trim() || value.length > max) throw new Error("Invalid graph string");
  return value;
}
function props(value: unknown, allowed: string[], required = allowed) {
  const raw = object(value); keys(raw,allowed,required);
  return Object.fromEntries(Object.entries(raw).map(([k,v]) => [k,string(v)]));
}
function packageName(value: string) {
  if (!/^[A-Za-z][A-Za-z0-9.]*$/.test(value) || value === "R") throw new Error("Invalid package name or runtime dependency");
}
function packageKey(value: string) {
  if (!value.startsWith("R:")) throw new Error("Invalid parent package key");
  packageName(value.slice(2));
}
function validateOrcid(value: string) {
  if (!/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(value)) throw new Error("Invalid ORCID format");
  const digits = value.replaceAll("-","");
  let total = 0;
  for (const digit of digits.slice(0,15)) total = (total + Number(digit)) * 2;
  const check = (12-total%11)%11;
  if (digits[15] !== (check === 10 ? "X" : String(check))) throw new Error("Invalid ORCID checksum");
}
function nodeProps(type: GraphNodeType, value: unknown) {
  let p: Record<string,string>;
  switch (type) {
    case "Package":
      p = props(value,["ecosystem","package_name"]);
      if (p.ecosystem !== "R") throw new Error("Invalid ecosystem");
      packageName(p.package_name); return p;
    case "Release":
      p = props(value,["package_key","version"]); packageKey(p.package_key); return p;
    case "Function":
      p = props(value,["package_key","symbol"]); packageKey(p.package_key); return p;
    case "Person":
      p = props(value,["orcid","email"],[]);
      if (p.orcid) validateOrcid(p.orcid);
      if (p.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email)) throw new Error("Invalid explicit email");
      return p;
    case "License": return props(value,["expression"]);
    case "Topic": return props(value,["label"]);
  }
}
function span(value: Record<string,unknown>, content: string): Span {
  const quote = string(value.quote,2000);
  const start = value.spanStart, end = value.spanEnd;
  const chars = [...content];
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || Number(start)<0 || Number(end)<=Number(start) ||
      Number(end)>chars.length || chars.slice(Number(start),Number(end)).join("") !== quote) {
    throw new Error("Graph evidence must match Unicode code-point offsets in the chunk");
  }
  return {quote,spanStart:Number(start),spanEnd:Number(end)};
}

// These checks establish shape and exact provenance, not semantic entailment or personal identity.
// Never persist candidate IDs as canonical keys, or trust a model-supplied URL or method.
export function validateGraphCandidates(text: string, content: string): GraphCandidates {
  if (text.length>100_000) throw new Error("Graph output exceeds size limit");
  const raw = object(JSON.parse(text)); keys(raw,["nodes","edges"]);
  if (!Array.isArray(raw.nodes) || !Array.isArray(raw.edges) || raw.nodes.length>80 || raw.edges.length>160) {
    throw new Error("Invalid graph candidate arrays");
  }
  const nodes = raw.nodes.map(value => {
    const n = object(value); keys(n,["id","type","name","props","quote","spanStart","spanEnd"]);
    const id = string(n.id,50), type = n.type as GraphNodeType;
    if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(id) || !graphNodeTypes.includes(type)) throw new Error("Invalid node ID or type");
    return {id,type,name:string(n.name),props:nodeProps(type,n.props),...span(n,content)};
  });
  const byId = new Map(nodes.map(n => [n.id,n]));
  if (byId.size !== nodes.length) throw new Error("Duplicate candidate node IDs");
  const edges = raw.edges.map(value => {
    const e = object(value); keys(e,["type","source","target","props","quote","spanStart","spanEnd"]);
    const type = e.type as GraphEdgeType;
    if (!Object.hasOwn(graphEndpoints,type)) throw new Error("Unknown edge type");
    const source = string(e.source,50), target = string(e.target,50);
    const from = byId.get(source), to = byId.get(target);
    if (from?.type !== "Package" || to?.type !== graphEndpoints[type]) throw new Error("Invalid edge endpoints");
    const p = type === "DEPENDS_ON" ? props(e.props,["kind","constraint_raw"],["kind"]) :
      type === "SUGGESTS" ? props(e.props,["constraint_raw"],[]) :
      type === "AUTHORED_BY" ? props(e.props,["role"]) : props(e.props,[]);
    if (type === "DEPENDS_ON" && !["depends","imports"].includes(p.kind)) throw new Error("Invalid dependency kind");
    if (type === "AUTHORED_BY" && p.role !== "aut") throw new Error("Authorship requires aut role");
    if ((type === "HAS_RELEASE" || type === "PROVIDES_FUNCTION") && to.props.package_key !== `R:${from.props.package_name}`) {
      throw new Error("Target belongs to another package");
    }
    return {type,source,target,props:p,...span(e,content)};
  });
  return {nodes,edges};
}
