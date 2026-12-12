import type { PoolClient } from "pg";
import { contentHash, searchableText, type Content } from "./document.ts";
import { eligiblePackage } from "./chunking.ts";

export function validateRepair(doc: Content, url: string) {
  if (!doc.title.trim() || !doc.blocks.length || doc.fields.package !== eligiblePackage(url)) throw new Error("Missing title, blocks, or package identity");
  if (!doc.fields.version || !doc.fields.license) throw new Error("Missing release or license metadata");
  const text = searchableText({ ...doc, fields: {} });
  for (const [key, value] of Object.entries(doc.fields)) {
    if (typeof value !== "string" || !value.trim()) throw new Error(`Invalid field ${key}`);
    if (key !== "package" && !text.includes(value)) throw new Error(`Field lacks block support: ${key}`);
  }
  if (!doc.links.every(l => typeof l.text === "string" && /^https?:\/\//.test(l.target))) throw new Error("Invalid links");
}

export type RepairCandidate = { id: string; url: string; version: number; hash: string; raw_id: string | null };
// Caller owns the transaction: version, page pointer, audit and trigger outbox commit atomically.
export async function applyRepair(c: PoolClient, row: RepairCandidate, doc: Content | undefined,
  runId: string, extractorHash: string, failure: string | null = null) {
  const current = (await c.query("SELECT version,hash,removed FROM pages WHERE id=$1 FOR UPDATE", [row.id])).rows[0];
  let outcome = "unchanged", detail = failure, hash = row.hash;
  if (!current || current.version !== row.version || current.hash !== row.hash || current.removed) {
    outcome = "conflict"; detail = "Concurrent crawl; rerun preparation against current version";
  } else if (!doc || failure) outcome = "quarantined";
  else {
    try { validateRepair(doc,row.url); hash = contentHash(doc); outcome = hash === row.hash ? "unchanged" : "changed"; }
    catch (error) { outcome = "quarantined"; detail = String(error); }
  }
  if (outcome === "changed" && doc) {
    await c.query(`INSERT INTO versions(page_id,version,raw_id,title,blocks,fields,links,hash)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8)`, [row.id,row.version+1,row.raw_id,doc.title,JSON.stringify(doc.blocks),doc.fields,JSON.stringify(doc.links),hash]);
    await c.query(`UPDATE pages SET version=$2,hash=$3,search_text=$4,search_vector=to_tsvector('simple',$4) WHERE id=$1`,
      [row.id,row.version+1,hash,searchableText(doc)]);
  }
  await c.query(`INSERT INTO phase2_repair_audit(run_id,page_id,raw_id,extractor_hash,old_version,new_version,old_hash,new_hash,outcome,detail)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, [runId,row.id,row.raw_id,extractorHash,row.version,
    row.version+(outcome === "changed" ? 1 : 0),row.hash,hash,outcome,detail]);
  return { outcome, detail, hash };
}
