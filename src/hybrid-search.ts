import type { PoolClient } from "pg";
import { lexicalTerms, reciprocalRankFusion, retrievalSettings, type Evidence } from "./rag-contract.ts";

// Identical eligibility and site scope apply to readiness, snapshot identity and both retrievers.
export const eligibleSQL = `(p.url ~ '^https://cran[.]r-project[.]org/web/packages/[A-Za-z][A-Za-z0-9.]*/index[.]html$'
  OR p.url ~ '^https://rdrr[.]io/cran/[A-Za-z][A-Za-z0-9.]*/$'
  OR p.url ~ '^https://r-pkg[.]org/pkg/[A-Za-z][A-Za-z0-9.]*$')`;

export async function corpusState(c: PoolClient, configHash: string, sites: string[]) {
  return (await c.query(`SELECT
    md5(coalesce(string_agg(concat_ws(':',p.id,p.version,p.hash,p.removed,coalesce(s.status,'pending')),',' ORDER BY p.id),'') ||
      coalesce((SELECT active::text FROM phase2_index_configs WHERE hash=$1),'missing')) AS signature,
    count(*) FILTER(WHERE NOT p.removed AND coalesce(s.status,'pending')<>'ready')::int AS pending,
    count(*) FILTER(WHERE NOT p.removed AND s.status='ready')::int AS ready
    FROM pages p LEFT JOIN phase2_index_state s ON s.page_id=p.id AND s.document_version=p.version AND s.config_hash=$1
    WHERE p.site=ANY($2::text[]) AND p.version>0 AND ${eligibleSQL}`, [configHash,sites])).rows[0] as {
      signature: string; pending: number; ready: number };
}

export async function hybridSearch(c: PoolClient, input: { question: string; sites: string[]; configHash: string;
  modelKey: string; vector: number[]; limit: number; maxEvidenceChars?: number }) {
  const terms = lexicalTerms(input.question);
  const lexicalQuery = terms.map(t => `"${t}"`).join(" OR ");
  const keyword = lexicalQuery ? (await c.query(`WITH terms AS (SELECT websearch_to_tsquery('simple',$3) AS q)
    SELECT c.id,ts_rank_cd(to_tsvector('simple',c.content),q) AS chunk_score,ts_rank(p.search_vector,q) AS page_score
    FROM phase2_current_chunks c JOIN pages p ON p.id=c.page_id
    JOIN versions v ON (v.page_id,v.version)=(p.id,p.version) CROSS JOIN terms
    WHERE c.config_hash=$1 AND c.site=ANY($2::text[]) AND ${eligibleSQL} AND p.search_vector @@ q
    ORDER BY CASE WHEN lower(v.fields->>'package')=ANY($4::text[]) THEN 0 ELSE 1 END,
      chunk_score DESC,page_score DESC,c.id LIMIT $5`,
    [input.configHash,input.sites,lexicalQuery,terms,retrievalSettings.candidates])).rows : [];
  const vector = (await c.query(`SELECT c.id,1-(e.embedding <=> $4::vector) AS similarity
    FROM phase2_current_chunks c JOIN pages p ON p.id=c.page_id
    JOIN phase2_chunk_embeddings l ON l.chunk_id=c.id AND l.model_key=$3
    JOIN phase2_embedding_cache e ON (e.model_key,e.input_hash)=(l.model_key,l.input_hash)
    WHERE c.config_hash=$1 AND c.site=ANY($2::text[]) AND ${eligibleSQL}
    ORDER BY e.embedding <=> $4::vector,c.id LIMIT $5`,
    [input.configHash,input.sites,input.modelKey,JSON.stringify(input.vector),retrievalSettings.candidates])).rows;
  const ranks = reciprocalRankFusion(keyword.map(r=>r.id),vector.map(r=>r.id));
  const rows = (await c.query(`SELECT c.*,v.title FROM phase2_current_chunks c
    JOIN versions v ON (v.page_id,v.version)=(c.page_id,c.document_version)
    WHERE c.id=ANY($1::uuid[]) AND c.config_hash=$2 AND c.site=ANY($3::text[])`,
    [ranks.map(r=>r.id),input.configHash,input.sites])).rows;
  const byId = new Map(rows.map(r=>[r.id,r]));
  const pageCounts = new Map<string,number>();
  const result: Evidence[] = [];
  let chars = 0;
  for (const rank of ranks) {
    const r = byId.get(rank.id);
    if (!r || (pageCounts.get(r.page_id) || 0) >= retrievalSettings.maxPerPage) continue;
    if (chars+r.content.length > (input.maxEvidenceChars ?? Infinity)) continue;
    pageCounts.set(r.page_id,(pageCounts.get(r.page_id) || 0)+1); chars+=r.content.length;
    result.push({ evidenceId:`E${result.length+1}`,chunkId:r.id,pageId:r.page_id,documentVersion:r.document_version,
      documentHash:r.document_hash,contentHash:r.content_hash,configHash:r.config_hash,sourceUrl:r.source_url,
      site:r.site,title:r.title,headingPath:r.heading_path,sourceLocator:r.source_locator,content:r.content,
      score:rank.score,keywordRank:rank.keywordRank,vectorRank:rank.vectorRank,
      keywordScore:rank.keywordRank ? Number(keyword[rank.keywordRank-1].chunk_score)+Number(keyword[rank.keywordRank-1].page_score) : null,
      vectorSimilarity:rank.vectorRank ? Number(vector[rank.vectorRank-1].similarity) : null });
    if (result.length===input.limit) break;
  }
  return result;
}
