import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { boss, configure, pool, queue, sites, startRun, transaction } from "./store.ts";
import { getModelRequest, enqueueModelRequest } from "./phase2-requests.ts";
import { validateModelRequest } from "./phase2-jobs.ts";
import { submitRagRequest, getRagRequest } from "./rag-requests.ts";
import {readGraph} from "./graph-api.ts";
const digest = (s: string) => createHash("sha256").update(s).digest();
const message = (e: unknown) => e instanceof Error ? e.message : String(e);
const send = (res: ServerResponse, data: unknown, status = 200) => {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(data));
};
async function body(req: IncomingMessage) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 16000) throw Error("Request too large");
  }
  return JSON.parse(raw || "{}");
}
const docsSQL = `SELECT p.id,p.url,p.site,p.version,p.removed,p.checked,p.hash,p.latest_fetch,v.title,v.fields
 FROM pages p JOIN versions v ON (v.page_id,v.version)=(p.id,p.version)`;
const runSQL = `SELECT r.*, count(f.url)::int AS total,count(*) FILTER(WHERE f.state='queued')::int AS pending,
 count(*) FILTER(WHERE f.state='saved')::int AS saved,count(*) FILTER(WHERE f.error IS NOT NULL)::int AS errors
 FROM runs r LEFT JOIN frontier f ON f.run_id=r.id`;
async function health() {
  const result = await pool.query(`SELECT (SELECT count(*)::int FROM workers WHERE seen>now()-interval '20 seconds') AS workers,
  (SELECT count(*)::int FROM pgboss.job WHERE name IN ('crawl-page','fetch-page') AND state IN ('created','retry')) AS queued`);
  return {
    status: "ok",
    ...result.rows[0]
  };
}
const files: Record<string, [string, string]> = {
  "/": ["public/index.html", "text/html"],
  "/app.js": ["public/app.js", "text/javascript"],
  "/styles.css": ["public/styles.css", "text/css"],
  "/phase2.css": ["public/phase2.css", "text/css"]
};
async function handle(req: IncomingMessage, res: ServerResponse) {
  const u = new URL(req.url || "/", "http://localhost"),
    path = u.pathname,
    method = req.method;
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (method === "GET" && files[path]) {
    const [file, type] = files[path];
    const bytes = await readFile(file);
    res.writeHead(200, {
      "Content-Type": type
    });
    res.end(bytes);
    return;
  }
  if (path === "/health" && method === "GET") return send(res, await health());
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : req.headers.cookie?.match(/(?:^|;\s*)session=([a-f0-9]+)/)?.[1] || "";
  const key = digest(token).toString("hex");
  if (path === "/login" && method === "POST") {
    const {
        role,
        password
      } = await body(req),
      expected = role === "admin" ? process.env.ADMIN_PASSWORD : role === "viewer" ? process.env.VIEWER_PASSWORD : undefined;
    if (!expected || typeof password !== "string" || !timingSafeEqual(digest(password), digest(expected))) return send(res, {
      error: "Invalid credentials"
    }, 401);
    const fresh = randomBytes(32).toString("hex");
    await pool.query("INSERT INTO sessions VALUES($1,$2,now()+interval '8 hours')", [digest(fresh).toString("hex"), role]);
    res.setHeader("Set-Cookie", "session=" + fresh + "; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800");
    return send(res, {
      role,
      token: fresh
    });
  }
  const role = (await pool.query("SELECT role FROM sessions WHERE token_hash=$1 AND expires>now()", [key])).rows[0]?.role;
  if (!role) return send(res, {
    error: "Login required"
  }, 401);
  if (path === "/logout" && method === "POST") {
    await pool.query("DELETE FROM sessions WHERE token_hash=$1", [key]);
    res.setHeader("Set-Cookie", "session=; Path=/; Max-Age=0");
    return send(res, {
      ok: true
    });
  }
  if (method === "GET" && path === "/me") return send(res, {
    role,
    sites: sites.map(s => s.id)
  });
  const phase2Request = path.match(/^\/phase2\/requests\/([\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12})$/i)?.[1];
  if (method === "GET" && phase2Request) {
    const request = await getModelRequest(phase2Request);
    return send(res, request || { error: "Unknown Phase 2 request" }, request ? 200 : 404);
  }
  if (method === "GET" && path === "/openapi.json") {
    res.setHeader("Content-Type", "application/json");
    res.end(await readFile("docs/openapi.json"));
    return;
  }
  if ((path === "/ask" && method === "POST") || (path === "/search/hybrid" && method === "GET")) {
    const kind = path === "/ask" ? "ask" : "search";
    const input = kind === "ask" ? await body(req) : {question:u.searchParams.get("q"),
      sites:u.searchParams.getAll("site").flatMap(s=>s.split(",")),configHash:u.searchParams.get("configHash") || undefined,
      limit:u.searchParams.has("limit") ? Number(u.searchParams.get("limit")) : undefined};
    return send(res,await submitRagRequest(kind,input,key),202);
  }
  if(method==='GET'&&(path==='/graph/nodes'||path==='/graph/status'))return send(res,await readGraph(u,undefined,path==='/graph/status'));
  const graphNode=path.match(/^\/graph\/nodes\/([^/]+)\/neighbors$/)?.[1];
  if(method==='GET'&&graphNode) {
    const result=await readGraph(u,graphNode);
    return send(res,result||{error:'Unknown graph node in the selected sources'},result?200:404);
  }
  const ragRequest = path.match(/^\/rag\/requests\/([\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12})$/i)?.[1];
  if (method === "GET" && ragRequest) {
    const request = await getRagRequest(ragRequest,key,role === "admin");
    return send(res,request || {error:"Unknown RAG request"},request ? 200 : 404);
  }
  if ((method === "POST" || path.startsWith("/dlq")) && role !== "admin") return send(res, {
    error: "Admin role required"
  }, 403);
  if (path === "/phase2/index-configs" && method === "GET") {
    return send(res, (await pool.query("SELECT hash,name,configuration,active FROM phase2_index_configs ORDER BY name,hash")).rows);
  }
  if (path === "/phase2/index-status" && method === "GET") {
    const pageId = u.searchParams.get("pageId");
    if (!pageId || !/^[1-9]\d*$/.test(pageId)) return send(res, { error: "A positive pageId is required" }, 400);
    return send(res, (await pool.query(`SELECT s.*,
      (SELECT count(*)::int FROM phase2_chunks c WHERE (c.page_id,c.document_version,c.config_hash)=(s.page_id,s.version,s.config_hash)) AS chunks
      FROM phase2_current_index_status s WHERE page_id=$1 ORDER BY config_hash`, [pageId])).rows);
  }
  if (path === "/phase2/requests" && method === "POST") {
    const b = await body(req);
    try {
      validateModelRequest(b.kind, b.payload);
      if (!b.cacheIdentity || typeof b.cacheIdentity !== "object" || Array.isArray(b.cacheIdentity)) {
        throw new Error("cacheIdentity must be an object containing the input/configuration identity");
      }
    } catch (error) {
      return send(res, { error: message(error) }, 400);
    }
    const request = await enqueueModelRequest({ kind: b.kind, payload: b.payload, cacheIdentity: b.cacheIdentity });
    return send(res, { ...request, statusUrl: `/phase2/requests/${request.id}` }, 202);
  }
  if (path === "/crawls" && method === "GET") return send(res, (await pool.query(runSQL + " GROUP BY r.id ORDER BY r.started_at DESC LIMIT 100")).rows);
  if (path === "/crawls" && method === "POST") {
    const b = await body(req);
    return send(res, {
      id: await startRun(b.site, b.mode || "full", b.maxPages ?? 160, b.maxDepth ?? 35)
    }, 201);
  }
  const run = path.match(/^\/crawls\/([\da-f-]{36})$/i)?.[1];
  if (run && method === "GET") {
    const r = (await pool.query(runSQL + " WHERE r.id=$1 GROUP BY r.id", [run])).rows[0];
    if (!r) return send(res, {
      error: "Unknown crawl"
    }, 404);
    return send(res, {
      ...r,
      issues: (await pool.query("SELECT url,state,error,attempts FROM frontier WHERE run_id=$1 AND error IS NOT NULL ORDER BY url LIMIT 100", [run])).rows
    });
  }
  if (path === "/dlq" && method === "GET") return send(res, (await pool.query("SELECT * FROM dead_jobs WHERE retried_at IS NULL ORDER BY id LIMIT 200")).rows);
  const dlq = path.match(/^\/dlq\/([\da-f-]{36})\/retry$/i)?.[1];
  if (dlq && method === "POST") {
    const result = await transaction(async c => {
      const j = (await c.query("SELECT d.*,f.depth,r.site FROM dead_jobs d JOIN frontier f ON f.job_id=d.id JOIN runs r ON r.id=f.run_id WHERE d.id=$1 AND retried_at IS NULL FOR UPDATE OF d", [dlq])).rows[0];
      if (!j) return null;
      const k = randomUUID();
      await c.query("UPDATE runs SET finished_at=NULL WHERE id=$1", [j.run_id]);
      await c.query("UPDATE frontier SET state='queued',error=NULL,attempts=0,job_id=$2 WHERE job_id=$1", [dlq, k]);
      await boss.send(queue, {
        key: k,
        url: j.url,
        depth: j.depth,
        site: j.site,
        run: j.run_id
      }, {
        id: k,
        db: {
          executeSql: (q, v) => c.query(q, v)
        }
      });
      await c.query("UPDATE dead_jobs SET retried_at=now() WHERE id=$1", [dlq]);
      return k;
    });
    return send(res, result ? {
      id: result
    } : {
      error: "Already retried or unknown"
    }, result ? 201 : 409);
  }
  const raw = path.match(/^\/pages\/(\d+)\/raw$/)?.[1];
  if (raw && method === "GET") {
    const row = (await pool.query("SELECT * FROM page_fetches WHERE id=$1", [raw])).rows[0];
    return send(res, row || {
      error: "Unknown fetch"
    }, row ? 200 : 404);
  }
  const doc = path.match(/^\/documents\/(\d+)(\/versions)?$/);
  if (method === "GET" && doc) {
    const row = (await pool.query(docsSQL + " WHERE p.id=$1", [doc[1]])).rows[0];
    if (!row) return send(res, {
      error: "Unknown document"
    }, 404);
    const versions = (await pool.query("SELECT * FROM versions WHERE page_id=$1 ORDER BY version DESC", [doc[1]])).rows;
    return send(res, doc[2] ? versions : {
      ...row,
      blocks: versions[0].blocks,
      links: versions[0].links
    });
  }
  if (method === "GET" && (path === "/documents" || path === "/search")) {
    const page = Number(u.searchParams.get("page") || 1),
      size = Number(u.searchParams.get("size") || 25);
    if (!Number.isSafeInteger(page) || page < 1 || page > 100000 || !Number.isInteger(size) || size < 1 || size > 100) return send(res, {
      error: "Invalid pagination"
    }, 400);
    const args = [u.searchParams.get("site") || null, size, (page - 1) * size];
    const filter = " WHERE NOT p.removed AND ($1::text IS NULL OR p.site=$1)";
    if (path === "/documents") return send(res, (await pool.query(docsSQL + filter + " ORDER BY p.id LIMIT $2 OFFSET $3", args)).rows);
    const query = u.searchParams.get("q")?.trim();
    if (!query) return send(res, {
      error: "Enter a keyword"
    }, 400);
    const result = await pool.query(`SELECT p.id,p.site,p.url,v.title,p.version,ts_headline('simple',p.search_text,q,
       'StartSel=[[,StopSel=]],MaxWords=28,MinWords=8') AS snippet FROM pages p JOIN versions v ON (v.page_id,v.version)=(p.id,p.version)
       CROSS JOIN websearch_to_tsquery('simple',$4) AS terms(q) ${filter} AND p.search_vector @@ q ORDER BY ts_rank(p.search_vector,q) DESC,p.id LIMIT $2 OFFSET $3`, [...args, query]);
    return send(res, result.rows);
  }
  send(res, {
    error: "Unknown endpoint"
  }, 404);
}
async function main() {
  if (!process.env.ADMIN_PASSWORD || !process.env.VIEWER_PASSWORD || process.env.ADMIN_PASSWORD === process.env.VIEWER_PASSWORD) throw Error("Set distinct admin and viewer passwords");
  await configure();
  createServer((req, res) => handle(req, res).catch(e => {
    const msg = message(e);
    console.error(msg);
    const status = (e as {
      code?: string;
    }).code === "23505" ? 409 : /Invalid |Unknown site|JSON|too large/i.test(msg) ? 400 : 500;
    send(res, {
      error: status === 409 ? "This site already has an active crawl" : status === 400 ? msg : "Server error; check API logs"
    }, status);
  })).listen(Number(process.env.PORT || 3000), "0.0.0.0");
}
main().catch(e => {
  console.error(e);
  process.exit(1);
});
