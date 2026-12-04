// Bounded discovery probe only. Does not enqueue pages or activate a new source.
import { mkdir, writeFile } from "node:fs/promises";
import { pool, type Site } from "../src/store.ts";
import { getPage, closeBrowser } from "../src/network.ts";

const destination = "/tmp/apparel-public-preflight";
const site: Site = {
  id: "posit",
  seed: "https://packagemanager.posit.co/client/#/repos/cran/packages",
  mode: "js",
  gapMs: 2500,
  timeoutMs: 45000,
  path: "^/client/?$",
  ready: "a[href*='/packages/']"
};
const result: Record<string, unknown> = {
  site: site.id, seed: site.seed, checked_at: new Date().toISOString(),
  integration_verified: false,
  note: "Inspect policy, rendered links and package content before integration. Hash routes are not yet supported by the crawler."
};
await mkdir(destination, { recursive: true });
try {
  const source = await getPage(site.seed, { ...site, mode: "static" });
  await writeFile(`${destination}/posit-seed.html`, source.text);
  result.seed_status = source.status;
  if (source.status !== 200) throw Error("Seed HTTP " + source.status);
  const page = await getPage(site.seed, site, {}, async data => {
    await writeFile(`${destination}/posit-browser.html`, data.html);
    await writeFile(`${destination}/posit-browser.json`, JSON.stringify({ url: data.url, errors: data.errors }, null, 2));
  });
  result.rendered_status = page.status;
  result.rendered_bytes = Buffer.byteLength(page.text);
  result.package_link_selector_found = true;
  console.log("Posit rendered package links. Integration is still pending inspection.");
} catch (error) {
  result.error = String(error);
  process.exitCode = 1;
  console.error(result.error);
} finally {
  try {
    const policy = (await pool.query("SELECT rules,expires FROM robots_cache WHERE origin=$1", [new URL(site.seed).origin])).rows[0];
    if (policy) {
      await writeFile(`${destination}/posit-robots.txt`, policy.rules);
      result.robots_expires = policy.expires;
    }
    await writeFile(`${destination}/posit-result.json`, JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await closeBrowser();
    await pool.end();
  }
}
