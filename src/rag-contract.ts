import { hashModelInput } from "./model-provider.ts";

export const ragSites = ["cran", "rdrr", "metacran"];
export const retrievalSettings = { version: "hybrid-rrf-v1", rrfK: 60, candidates: 60,
  maxPerPage: 3, maxEvidenceChars: 16000 };
export const generationOptions = { json: true, temperature: 0, seed: 42, contextTokens: 8192, maxTokens: 1400 };
export const refusalText = "I couldn't find enough evidence in the indexed sources to answer this question.";
export type Evidence = {
  evidenceId: string; chunkId: string; pageId: string; documentVersion: number; documentHash: string;
  contentHash: string; configHash: string; sourceUrl: string; site: string; title: string;
  headingPath: string[]; sourceLocator: Record<string, unknown>; content: string;
  score: number; keywordRank: number | null; vectorRank: number | null;
  keywordScore: number | null; vectorSimilarity: number | null;
};
export type Citation = { id: string; evidenceId: string; chunkId: string; pageId: string;
  documentVersion: number; documentHash: string; sourceUrl: string; site: string;
  quote: string; spanStart: number; spanEnd: number; offsetUnit: "unicode_code_points" };
export type Draft = { answerable: boolean; claims: { id: string; text: string; citations: Citation[] }[] };

export function parseRagInput(value: unknown, kind: "search" | "ask") {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid request body");
  const v = value as Record<string, unknown>;
  if (v.mode !== undefined && !["rag","graph"].includes(v.mode as string)) throw new Error("Invalid mode: use rag or graph");
  if (kind === "search" && v.mode === "graph") throw new Error("Invalid mode for hybrid search");
  if (v.depth !== undefined && (!Number.isInteger(v.depth) || Number(v.depth)<1 || Number(v.depth)>6)) throw new Error("Invalid depth: use 1-6");
  if (typeof v.question !== "string" || !v.question.trim() || v.question.length > 1500) throw new Error("Invalid question: use 1-1500 characters");
  if (v.sites !== undefined && (!Array.isArray(v.sites) || v.sites.some(s => typeof s !== "string" || !ragSites.includes(s)))) throw new Error("Invalid sites");
  if (v.configHash !== undefined && (typeof v.configHash !== "string" || !/^[0-9a-f]{64}$/.test(v.configHash))) throw new Error("Invalid configHash");
  if (v.limit !== undefined && (!Number.isInteger(v.limit) || Number(v.limit) < 1 || Number(v.limit) > 10)) throw new Error("Invalid limit: use 1-10");
  if (v.idempotencyKey !== undefined && (typeof v.idempotencyKey !== "string" || !/^[\w.-]{1,100}$/.test(v.idempotencyKey))) throw new Error("Invalid idempotencyKey");
  return { question: v.question.trim(), sites: [...new Set((v.sites as string[] | undefined)?.length ? v.sites as string[] : ragSites)].sort(),
    configHash: v.configHash as string | undefined, limit: Number(v.limit ?? (kind === "search" ? 5 : 8)),
    idempotencyKey: v.idempotencyKey as string | undefined, mode:(v.mode || "rag") as "rag"|"graph", depth:Number(v.depth ?? 2) };
}

export function reciprocalRankFusion(keyword: string[], vector: string[], k = retrievalSettings.rrfK) {
  const ranks = new Map<string, { id: string; score: number; keywordRank: number | null; vectorRank: number | null }>();
  for (const [channel, ids] of [["keywordRank", keyword], ["vectorRank", vector]] as const) {
    [...new Set(ids)].forEach((id, i) => {
      const row = ranks.get(id) || { id, score: 0, keywordRank: null, vectorRank: null };
      row[channel] = i + 1; row.score += 1 / (k + i + 1); ranks.set(id, row);
    });
  }
  return [...ranks.values()].sort((a,b) => b.score-a.score || a.id.localeCompare(b.id));
}

export function lexicalTerms(question: string) {
  const stop = new Set("a an the what which where when why how is are was were be been do does did of for to by from with in on at as and or that this these those it its can could would should tell me about according stored page pages package packages reported report list lists using use".split(" "));
  return [...new Set((question.toLowerCase().match(/[a-z0-9][a-z0-9_.+-]*/g) || [])
    .map(s => s.replace(/[.+-]+$/, "")).filter(s => s && !stop.has(s)))].slice(0,40);
}

export function validateDraft(text: string, evidence: Evidence[]): Draft {
  if (text.length > 20000) throw new Error("Answer exceeds validation limit");
  const v = JSON.parse(text);
  if (!v || typeof v.answerable !== "boolean" || !Array.isArray(v.claims) || Object.keys(v).some(k => !["answerable","claims"].includes(k))) throw new Error("Invalid answer schema");
  if (!v.answerable) {
    if (v.claims.length) throw new Error("Refusal must not contain claims");
    return { answerable: false, claims: [] };
  }
  if (!v.claims.length || v.claims.length > 8) throw new Error("Answer needs 1-8 cited claims");
  const byId = new Map(evidence.map(e => [e.evidenceId,e]));
  const claims = v.claims.map((claim: Record<string, unknown>, i: number) => {
    if (!claim || typeof claim.text !== "string" || !claim.text.trim() || claim.text.length > 700 ||
      /https?:\/\/|\[\d+\]|\[E\d+\]/.test(claim.text) || !Array.isArray(claim.citations) ||
      claim.citations.length < 1 || claim.citations.length > 4 || Object.keys(claim).some(k => !["text","citations"].includes(k))) throw new Error("Invalid or uncited claim");
    const citations: Citation[] = claim.citations.map((ref: { evidenceId: string; quote: string }, j: number) => {
      const e = ref && byId.get(ref.evidenceId);
      if (!e || typeof ref.quote !== "string" || ref.quote.trim().length < 5 || ref.quote.length > 500 ||
        Object.keys(ref).some(k => !["evidenceId","quote"].includes(k))) throw new Error("Unknown evidence ID or invalid citation");
      const start = e.content.indexOf(ref.quote);
      if (start < 0) throw new Error("Citation quote does not match retrieved content");
      const spanStart = Array.from(e.content.slice(0,start)).length;
      return { id: `C${i+1}.${j+1}`, evidenceId: e.evidenceId, chunkId: e.chunkId, pageId: e.pageId,
        documentVersion: e.documentVersion, documentHash: e.documentHash, sourceUrl: e.sourceUrl, site: e.site,
        quote: ref.quote, spanStart, spanEnd: spanStart+[...ref.quote].length, offsetUnit: "unicode_code_points" };
    });
    return { id: `C${i+1}`, text: claim.text.trim(), citations };
  });
  return { answerable: true, claims };
}

export function supportedDraft(text: string, draft: Draft) {
  try {
    const v = JSON.parse(text);
    return v.answersQuestion === true && Array.isArray(v.supportedClaimIds) &&
      v.supportedClaimIds.length === draft.claims.length && new Set(v.supportedClaimIds).size === draft.claims.length &&
      draft.claims.every(c => v.supportedClaimIds.includes(c.id)) &&
      Object.keys(v).every(k => ["answersQuestion","supportedClaimIds"].includes(k));
  } catch { return false; }
}
export const promptIdentity = (answer: string, verify: string) => hashModelInput({ answer, verify, generationOptions });
