import { mkdir, writeFile } from "node:fs/promises";
import { pool } from "../src/store.ts";
import { chunkDocument, chunkSettings, eligiblePackage, authorMentions } from "../src/chunking.ts";
try {
  const rows = (await pool.query(`SELECT p.id,p.url,p.site,p.version,p.hash,p.removed,v.title,v.blocks,v.fields,v.links
    FROM pages p JOIN versions v ON (v.page_id,v.version)=(p.id,p.version)
    WHERE NOT p.removed ORDER BY p.url`)).rows;
  const eligible = rows.filter(r => eligiblePackage(r.url));
  const settings = Object.fromEntries(Object.entries(chunkSettings).map(([name,config]) => {
    const counts: number[] = [], lengths: number[] = [];
    let oversized = 0;
    for (const doc of eligible) {
      const chunks = chunkDocument(doc,doc.url,config);
      counts.push(chunks.length); lengths.push(...chunks.map(c=>c.content.length));
      oversized += chunks.filter(c=>c.sourceLocator.oversized).length;
    }
    lengths.sort((a,b)=>a-b);
    return [name,{configuration:config,documents:eligible.length,chunks:lengths.length,maxChunksPerDocument:Math.max(...counts),
      medianChars:lengths[Math.floor(lengths.length/2)],p95Chars:lengths[Math.floor(lengths.length*.95)],maxChars:Math.max(...lengths),oversized}];
  }));
  const samples = ["https://r-pkg.org/pkg/abctools","https://r-pkg.org/pkg/dplyr","https://r-pkg.org/pkg/ggplot2"]
    .map(url=>eligible.find(d=>d.url===url)).filter(Boolean).map(doc=>({url:doc.url,fields:doc.fields,
      authors:authorMentions(doc),originalBlocks:doc.blocks,compact:chunkDocument(doc,doc.url,chunkSettings.compact)}));
  await mkdir("artifacts/step4",{recursive:true});
  await writeFile("artifacts/step4/current-corpus.json",JSON.stringify(rows,null,2));
  await writeFile("artifacts/step4/chunk-inspection.json",JSON.stringify({settings,samples},null,2));
  console.log(JSON.stringify(settings));
} finally { await pool.end(); }
