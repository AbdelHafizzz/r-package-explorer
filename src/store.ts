import "dotenv/config";
import { randomUUID } from "node:crypto";
import { Pool, type PoolClient } from "pg";
import { PgBoss } from "pg-boss";
import { readFile } from "node:fs/promises";

export const connection = { host: process.env.POSTGRES_HOST, port: Number(process.env.POSTGRES_PORT || 5432),
  database: process.env.POSTGRES_DB, user: process.env.POSTGRES_USER, password: process.env.POSTGRES_PASSWORD };
export const pool = new Pool(connection);
export const boss = new PgBoss(connection);
boss.on("error", console.error);
export const queue = "crawl-page";
export type Site = { id:string; seed:string; mode:"static"|"js"; gapMs:number; path:string; local?:boolean; ready?:string; timeoutMs?:number; seeds?:string[]; productPath?:string };
export type Task = { run:string; site:string; url:string; depth:number; key:string };
export let sites:Site[] = [];
export async function configure() {
  sites = JSON.parse(await readFile(process.env.SITES_FILE || "config/sites.json","utf8"));
  for (const s of sites) {
    if (!Number.isFinite(s.gapMs) || s.gapMs < 1 || !["static","js"].includes(s.mode)) throw Error("Invalid site config: "+s.id);
    new RegExp(s.path);
  }
  await boss.start();
  await boss.createQueue("crawl-dead");
  await boss.createQueue(queue,{deadLetter:"crawl-dead",retryLimit:2,retryDelay:2,retryBackoff:true,expireInSeconds:180,heartbeatSeconds:15});
}
export async function transaction<T>(fn:(c:PoolClient)=>Promise<T>):Promise<T>{
  const c=await pool.connect();
  try { await c.query("BEGIN"); const result=await fn(c); await c.query("COMMIT"); return result; }
  catch(e){await c.query("ROLLBACK");throw e;} finally{c.release();}
}
export function cleanURL(link:string, base:string){
  try { const u=new URL(link,base); if(!["http:","https:"].includes(u.protocol)||u.username||u.password)return null;
    u.hash=""; for(const k of [...u.searchParams.keys()])if(/^utm_|^fbclid$/.test(k))u.searchParams.delete(k);
    return u.href;
  }catch{return null;}
}
export function scoped(url:string,s:Site){const u=new URL(url); return u.origin===new URL(s.seed).origin && new RegExp(s.path).test(u.pathname);}
export async function schedule(c:PoolClient, run:string, s:Site, links:string[], depth:number) {
  const r=(await c.query("SELECT max_depth,max_pages FROM runs WHERE id=$1 FOR UPDATE",[run])).rows[0];
  if(depth>r.max_depth)return;
  let slots=r.max_pages-Number((await c.query("SELECT count(*) FROM frontier WHERE run_id=$1",[run])).rows[0].count);
  for(const url of new Set(links)){
    if(slots<=0)break;
    if(!scoped(url,s))continue;
    const key=randomUUID();
    const added=await c.query("INSERT INTO frontier(run_id,url,depth,job_id) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING",[run,url,depth,key]);
    if(!added.rowCount)continue;
    await boss.send(queue,{run,site:s.id,url,depth,key},{id:key,db:{executeSql:(q,v)=>c.query(q,v)}});
    slots--;
  }
}
export async function startRun(site:string,mode:string,limit:number,depth:number){
  const s=sites.find(x=>x.id===site); if(!s)throw Error("Unknown site");
  if(!["full","incremental"].includes(mode)||!Number.isInteger(limit)||limit<1||limit>2000||!Number.isInteger(depth)||depth<0||depth>100)throw Error("Invalid crawl options");
  const run=randomUUID();
  await transaction(async c=>{
    await c.query("INSERT INTO runs(id,site,mode,max_pages,max_depth) VALUES($1,$2,$3,$4,$5)",[run,site,mode,limit,depth]);
    const links=[s.seed,...s.seeds||[]];
    if(mode==="incremental"){const known=await c.query("SELECT url FROM pages WHERE site=$1 ORDER BY id LIMIT $2",[site,limit]);links.push(...known.rows.map(p=>p.url));}
    await schedule(c,run,s,links,0);
  });
  return run;
}
export async function settle(c:PoolClient,t:Task,state:string,error:string|null=null) {
  await c.query("SELECT id FROM runs WHERE id=$1 FOR UPDATE",[t.run]);
  await c.query("UPDATE frontier SET state=$1,error=$2 WHERE job_id=$3",[state,error,t.key]);
  await c.query("UPDATE runs SET finished_at=now() WHERE id=$1 AND finished_at IS NULL AND NOT EXISTS (SELECT 1 FROM frontier WHERE run_id=$1 AND state='queued')",[t.run]);
}
