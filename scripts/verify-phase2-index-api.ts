import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { pool } from "../src/store.ts";
const base=process.env.API_BASE_URL || "http://api:3000";
let token="";
try {
  for(const path of ["/phase2/index-configs","/phase2/index-status?pageId=1"]) assert.equal((await fetch(base+path)).status,401);
  const login=await fetch(base+"/login",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({role:"viewer",password:process.env.VIEWER_PASSWORD})});
  assert.equal(login.status,200);token=((await login.json()) as {token:string}).token;
  const headers={authorization:`Bearer ${token}`};
  const configs=await fetch(base+"/phase2/index-configs",{headers});assert.equal(configs.status,200);
  assert.equal(((await configs.json()) as unknown[]).length,2);
  assert.equal((await fetch(base+"/phase2/index-status?pageId=bad",{headers})).status,400);
  const page=(await pool.query("SELECT id FROM pages WHERE site='cran' AND NOT removed LIMIT 1")).rows[0];
  const response=await fetch(base+`/phase2/index-status?pageId=${page.id}`,{headers});assert.equal(response.status,200);
  const statuses=await response.json() as {status:string;chunks:number}[];
  assert.equal(statuses.length,2);assert.ok(statuses.every(s=>["pending","running","ready","failed","excluded"].includes(s.status)));
  console.log(JSON.stringify({status:"passed",unauthorized:401,viewerRead:200,invalidPageId:400,configurations:2,statuses}));
} finally {
  if(token)await pool.query("DELETE FROM sessions WHERE token_hash=$1",[createHash("sha256").update(token).digest("hex")]);
  await pool.end();
}
