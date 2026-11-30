import { type PoolClient } from "pg";
import { cleanURL, pool, sites, schedule, settle, transaction, type Task } from "./store.ts";
import { Blocked, getPage } from "./network.ts";
import { extract, contentHash, type Content } from "./document.ts";
export async function processTask(t: Task) {
  const task = (await pool.query("SELECT f.state,r.mode FROM frontier f JOIN runs r ON r.id=f.run_id WHERE f.job_id=$1", [t.key])).rows[0];
  if (!task || task.state !== "queued") return;
  const site = sites.find(s => s.id === t.site);
  if (!site) throw Error("Site configuration missing: " + t.site);
  const old = (await pool.query("SELECT p.*,v.links FROM pages p LEFT JOIN versions v ON v.page_id=p.id AND v.version=p.version WHERE url=$1", [t.url])).rows[0];
  const headers: Record<string, string> = {};
  if (task.mode === "incremental" && old && !old.removed && site.mode === "static") {
    if (old.etag) headers["If-None-Match"] = old.etag;
    if (old.modified) headers["If-Modified-Since"] = old.modified;
  }
  let page;
  try {
    page = await getPage(t.url, site, headers);
  } catch (e) {
    if (e instanceof Blocked) {
      await transaction(c => settle(c, t, "skipped", e.message));
      return;
    }
    throw e;
  }
  let doc: Content | undefined;
  let invalid = "";
  if (page.status === 200) {
    try {
      doc = await extract(page.text, t.url);
    } catch (e) {
      invalid = String(e);
      console.warn("Rejected document", t.url, invalid);
    }
  }
  if (page.status >= 500) throw Error("HTTP " + page.status);
  await transaction(async c => {
    await c.query("SELECT id FROM runs WHERE id=$1 FOR UPDATE", [t.run]);
    const fresh = (await c.query("SELECT state FROM frontier WHERE job_id=$1 FOR UPDATE", [t.key])).rows[0];
    if (!fresh || fresh.state !== "queued") return;
    const raw = await c.query("INSERT INTO page_fetches(url,status_code,fetched_at,raw_html,job_id,rendered_html) VALUES($1,$2,now(),$3,$4,$5) ON CONFLICT(job_id) DO NOTHING RETURNING id", [t.url, page.status, page.raw ?? page.text, t.key, page.raw === undefined ? null : page.text]);
    if (!raw.rowCount) throw Error("Inconsistent frontier: duplicate raw fetch");
    if (page.status === 404 || page.status === 410) {
      await c.query("UPDATE pages SET removed=true,latest_fetch=$2,checked=now() WHERE url=$1", [t.url, raw.rows[0].id]);
      await settle(c, t, "removed");
      return;
    }
    let links: {
      target: string;
      text: string;
    }[] = [];
    if (page.status === 304 && old) {
      await c.query("UPDATE pages SET checked=now() WHERE url=$1", [t.url]);
      links = old.links || [];
    } else if (doc) {
      links = doc.links;
      if (!site.productPath || new RegExp(site.productPath).test(new URL(t.url).pathname)) await saveVersion(c, t, doc, raw.rows[0].id, page.headers);
    } else {
      await settle(c, t, "rejected", invalid || "HTTP " + page.status);
      return;
    }
    const urls = links.map(l => cleanURL(l.target, t.url)).filter((u): u is string => !!u);
    await schedule(c, t.run, site, urls, t.depth + 1);
    await settle(c, t, "saved");
  });
}
async function saveVersion(c: PoolClient, t: Task, doc: Content, raw: string, headers: Headers) {
  const hash = contentHash(doc);
  const result = await c.query(`INSERT INTO pages(url,site,latest_fetch) VALUES($1,$2,$3)
    ON CONFLICT(url) DO UPDATE SET latest_fetch=excluded.latest_fetch,removed=false,checked=now() RETURNING id,hash,version`, [t.url, t.site, raw]);
  const p = result.rows[0];
  const version = p.hash === hash ? p.version : p.version + 1;
  if (p.hash !== hash) {
    await c.query("INSERT INTO versions(page_id,version,raw_id,title,blocks,fields,links,hash) VALUES($1,$2,$3,$4,$5,$6,$7,$8)", [p.id, version, raw, doc.title, JSON.stringify(doc.blocks), doc.fields, JSON.stringify(doc.links), hash]);
  }
  await c.query(`UPDATE pages SET version=$2,hash=$3,etag=$4,modified=$5,search_vector=to_tsvector('simple',$6) WHERE id=$1`, [p.id, version, hash, headers.get("etag"), headers.get("last-modified"), doc.title + " " + JSON.stringify(doc.blocks) + " " + Object.values(doc.fields).join(" ")]);
}
