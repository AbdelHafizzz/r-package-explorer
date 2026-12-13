import assert from "node:assert/strict";
import {mkdir,readFile,writeFile} from "node:fs/promises";
import {chromium} from "playwright-core";
const base=process.env.API_BASE_URL||"http://api:3000";
const browser=await chromium.launch({executablePath:"/usr/bin/chromium",headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
const context=await browser.newContext({viewport:{width:1280,height:900}}),page=await context.newPage();
const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
await mkdir('artifacts/step8',{recursive:true});
try {
  assert.equal((await fetch(base+'/graph/nodes?q=abctools')).status,401);
  await page.goto(base);await page.getByRole('combobox',{name:/^Role/}).selectOption('viewer');
  await page.getByLabel('Password',{exact:true}).fill(process.env.VIEWER_PASSWORD!);
  await page.getByRole('button',{name:'Sign in',exact:true}).click();
  await page.getByRole('heading',{name:'Crawl dashboard'}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Start crawl',exact:true}).count(),0);
  assert.equal((await context.request.post(base+'/crawls',{data:{site:'cran'}})).status(),403);
  const search=await context.request.get(base+'/graph/nodes?q=abctools');assert.equal(search.status(),200);
  const found=await search.json();assert.ok(found.nodes.length);const id=found.nodes.find((n:any)=>n.canonicalKey==='R:abctools').id;
  assert.equal((await context.request.get(base+`/graph/nodes/${id}/neighbors?depth=7`)).status(),400);
  assert.equal((await context.request.get(base+'/graph/nodes?q=x&site=invalid')).status(),400);
  assert.equal((await context.request.get(base+'/graph/nodes/00000000-0000-0000-0000-000000000000/neighbors')).status(),404);
  const scoped=await (await context.request.get(base+`/graph/nodes/${id}/neighbors?depth=2&site=cran`)).json();
  assert.ok(scoped.edges.every((e:any)=>e.evidence.every((p:any)=>p.site==='cran')));
  await page.getByRole('button',{name:'Ask',exact:true}).click();
  const questions=JSON.parse(await readFile('eval/questions.json','utf8')).questions;
  await page.getByLabel('Question',{exact:true}).fill(questions.find((q:any)=>q.id==='sf01').question);
  await page.getByRole('combobox',{name:/^Sources/}).selectOption('cran');
  await page.getByRole('button',{name:'Ask question',exact:true}).click();
  await page.getByRole('status').filter({hasText:'Answer ready'}).waitFor({timeout:180000});
  assert.match(await page.locator('.answer-claims').innerText(),/1\.1\.8/);
  assert.ok(await page.locator('.citation-list a').count()>0);
  await page.locator('.citation-link').first().click();assert.match(page.url(),/#citation-/);
  await page.screenshot({path:'artifacts/step8/ask-rag.png',fullPage:true});
  const graphQuestion="Give one example of a function provided by a package that abctools depends on, and name that dependency package. Cite both the dependency and function evidence.";
  await page.getByLabel('Question',{exact:true}).fill(graphQuestion);await page.getByLabel('Answer mode').selectOption('graph');
  await page.getByRole('combobox',{name:/^Sources/}).selectOption('');await page.getByRole('button',{name:'Ask question',exact:true}).click();
  await page.getByRole('heading',{name:graphQuestion,exact:true}).waitFor();
  await page.getByRole('status').filter({hasText:'Answer ready'}).waitFor({timeout:180000});
  assert.match(await page.locator('.answer-claims').innerText(),/abind/i);
  assert.ok(await page.locator('.citation-list a').count()>=2);
  await page.locator('summary').click();await page.getByRole('img',{name:/Relationship diagram/}).waitFor();
  await page.screenshot({path:'artifacts/step8/ask-graph.png',fullPage:true});
  await page.getByRole('button',{name:'Graph',exact:true}).click();await page.getByLabel('Find a node').fill('abctools');
  await page.getByRole('button',{name:'Find nodes',exact:true}).click();
  await page.getByLabel('Node search results').getByRole('button',{name:/abctools/}).first().click();
  await page.locator('.edge-list button').first().waitFor();await page.locator('.edge-list button').first().click();
  await page.getByRole('region',{name:'Relationship evidence'}).waitFor();
  assert.ok(await page.locator('.edge-evidence a').count()>0);
  await page.screenshot({path:'artifacts/step8/graph-desktop.png',fullPage:true});
  await page.setViewportSize({width:390,height:844});await page.screenshot({path:'artifacts/step8/graph-mobile.png',fullPage:true});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Mobile page overflows');
  // Browser-only fault injection validates UI states without changing persisted answers.
  const statusUrl='/rag/requests/'+await page.evaluate(()=>sessionStorage.getItem('askRequest'));
  await page.route('**'+statusUrl,route=>route.fulfill({json:{id:'test',status:'stale',question:'Changed source',mode:'graph',sites:['cran'],error:'Sources changed',result:null}}));
  await page.getByRole('button',{name:'Ask',exact:true}).click();await page.getByRole('status').filter({hasText:'Sources changed'}).waitFor();
  assert.equal(await page.locator('.answer-claims').count(),0);assert.equal(await page.locator('.citation-list').count(),0);
  await page.unroute('**'+statusUrl);
  for(const status of ['failed','succeeded']) {
    await page.route('**'+statusUrl,route=>route.fulfill({json:{id:'test',status,question:'Unsupported question',mode:'rag',sites:['cran'],error:status==='failed'?'Test processing failure':null,
      result:status==='succeeded'?{refused:true,answer:'The retrieved sources do not support this question.',claims:[],citations:[]}:null}}));
    await page.getByRole('button',{name:'Graph',exact:true}).click();await page.getByRole('button',{name:'Ask',exact:true}).click();
    await page.getByText(status==='failed'?'Test processing failure':'The retrieved sources do not support this question.',{exact:true}).waitFor();
    assert.equal(await page.locator('.citation-list').count(),0);await page.unroute('**'+statusUrl);
  }
  await page.getByRole('button',{name:'Sign out',exact:true}).click();await page.getByRole('heading',{name:'Sign in'}).waitFor();
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('askRequest')),null);
  await page.getByRole('combobox',{name:/^Role/}).selectOption('admin');await page.getByLabel('Password',{exact:true}).fill(process.env.ADMIN_PASSWORD!);
  await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.getByRole('button',{name:'Crawls',exact:true}).click();
  await page.getByRole('button',{name:'Start crawl',exact:true}).waitFor();
  assert.equal((await context.request.get(base+'/graph/status')).status(),200);
  assert.deepEqual(errors,[]);
  const report={status:'passed',viewerAndAdmin:true,unauthenticatedDenied:true,viewerWritesDenied:true,ragAnswer:true,graphAnswer:true,
    citationLinks:true,graphSearch:true,edgeEvidence:true,scopeValidation:true,mobileNoOverflow:true,staleAnswerWithheld:true,failureAndRefusalStates:true,logoutClearsRequest:true,browserErrors:errors};
  await writeFile('artifacts/step8/verification.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
} catch(error) {
  await page.screenshot({path:'artifacts/step8/failure.png',fullPage:true}).catch(()=>{});
  console.error(JSON.stringify({browserErrors:errors,pageText:await page.locator('body').innerText().catch(()=>''),url:page.url()}));throw error;
} finally {await browser.close();}
