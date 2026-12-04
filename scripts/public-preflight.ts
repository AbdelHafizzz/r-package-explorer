// Small diagnostic only: saves policy and extraction evidence, never starts a crawl.
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { pool, scoped, type Site } from "../src/store.ts";
import { getPage, closeBrowser } from "../src/network.ts";
import { extract } from "../src/document.ts";

const destination = "/tmp/apparel-public-preflight";
const profile = process.argv[2] || "config/sites.wholesale.json";
const sites: Site[] = JSON.parse(await readFile(profile, "utf8"));
const selected = process.argv.slice(3);
const results: Record<string, unknown>[] = [];
await mkdir(destination, { recursive: true });
try {
  for (const site of sites.filter(s => !s.local && (!selected.length || selected.includes(s.id)))) {
    const result: Record<string, unknown> = { site: site.id, profile, checked_at: new Date().toISOString(), seed: site.seed };
    try {
      // Keep the original response even if browser readiness or extraction fails.
      const source = await getPage(site.seed, { ...site, mode: "static" });
      await writeFile(`${destination}/${site.id}-seed.html`, source.text);
      if (source.status !== 200) throw Error("Seed HTTP " + source.status);
      const page = site.mode === "static" ? source : await getPage(site.seed, site, {}, async data => {
        await writeFile(`${destination}/${site.id}-browser.html`, data.html);
        await writeFile(`${destination}/${site.id}-browser.json`, JSON.stringify({ url: data.url, errors: data.errors }, null, 2));
      });
      if (page.status !== 200) throw Error("Seed HTTP " + page.status);
      const doc = await extract(page.text, page.url);
      await writeFile(`${destination}/${site.id}-seed.html`, page.raw ?? page.text);
      if (page.raw !== undefined) await writeFile(`${destination}/${site.id}-rendered.html`, page.text);
      result.seed_title = doc.title;
      result.rendered = page.raw !== undefined;
      result.html_changed_by_browser = page.raw !== undefined && page.raw !== page.text;
      // DOM serialization alone is not proof of JS-generated content.
      if (page.raw !== undefined) {
        let rawLinks = 0;
        try { rawLinks = (await extract(page.raw, page.url)).links.filter(l => scoped(l.target, site)).length; } catch { /* An empty app shell may be invalid before rendering. */ }
        result.raw_in_scope_links = rawLinks;
        result.rendered_in_scope_links = doc.links.filter(l => scoped(l.target, site)).length;
      }
      let links = doc.links;
      // Some profiles use an additional listing seed for product discovery.
      for (const seed of site.seeds || []) {
        const listing = await getPage(seed, site);
        if (listing.status !== 200) throw Error("Listing HTTP " + listing.status);
        links = links.concat((await extract(listing.text, listing.url)).links);
      }
      const products = [...new Set(links.map(l => l.target))].filter(url => url !== site.seed && scoped(url, site) && (!site.productPath || new RegExp(site.productPath).test(new URL(url).pathname)));
      result.discovered_product_links = products.length;
      if (!products.length) throw Error("No in-scope product links discovered");
      const sample = await getPage(products[0], site);
      if (sample.status !== 200) throw Error("Product HTTP " + sample.status);
      const product = await extract(sample.text, sample.url);
      await writeFile(`${destination}/${site.id}-sample.html`, sample.raw ?? sample.text);
      if (sample.raw !== undefined) await writeFile(`${destination}/${site.id}-sample-rendered.html`, sample.text);
      result.sample_url = sample.url;
      result.sample = product;
      result.ok = true;
    } catch (error) {
      result.ok = false;
      result.error = String(error);
      process.exitCode = 1;
    }
    const policy = (await pool.query("SELECT origin,rules,expires FROM robots_cache WHERE origin=$1", [new URL(site.seed).origin])).rows[0];
    if (policy) await writeFile(`${destination}/${site.id}-robots.txt`, policy.rules);
    result.robots = policy ? { origin: policy.origin, expires: policy.expires, file: `${site.id}-robots.txt` } : null;
    results.push(result);
    await writeFile(`${destination}/${site.id}-result.json`, JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result, null, 2));
    await writeFile(`${destination}/results.json`, JSON.stringify(results, null, 2));
  }
} finally {
  await pool.end();
  // Chromium is lazy and may keep the diagnostic process alive.
  await closeBrowser();
}
