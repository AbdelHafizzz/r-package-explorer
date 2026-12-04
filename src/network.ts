import { setTimeout as sleep } from "node:timers/promises";
import { chromium, type Browser } from "playwright-core";
import { pool, transaction, type Site } from "./store.ts";
import { isAllowed, retryAfter, crawlDelay } from "./policy.ts";
import { redirectTarget } from "./redirects.ts";
const agent = "RPackageExplorerBot/1.0 (" + (process.env.CRAWLER_CONTACT || "local demo") + ")";
let browser: Browser | undefined;
export async function closeBrowser() {
  await browser?.close();
  browser = undefined;
}
export class Blocked extends Error {}
export async function requestSlot(host: string, gap: number) {
  while (true) {
    const wait = await transaction(async c => {
      await c.query("INSERT INTO hosts(host) VALUES($1) ON CONFLICT DO NOTHING", [host]);
      await c.query("SELECT host FROM hosts WHERE host=$1 FOR UPDATE", [host]);
      const delta = await c.query("SELECT ceil(extract(epoch FROM (next_at-clock_timestamp()))*1000)::bigint AS ms FROM hosts WHERE host=$1", [host]);
      if (delta.rows[0].ms > 0) return Number(delta.rows[0].ms);
      await c.query("UPDATE hosts SET next_at=clock_timestamp()+$2*interval '1 millisecond' WHERE host=$1", [host, gap]);
      return 0;
    });
    if (!wait) return;
    await sleep(Math.min(wait, 1000));
  }
}
type Resource = {
  url: string;
  status: number;
  headers: Headers;
  text: string;
  raw?: string;
};
async function download(url: string, s: Site, headers: Record<string, string> = {}, check?: (target: string) => void, visited = new Set<string>()): Promise<Resource> {
  if (new URL(url).origin !== new URL(s.seed).origin) throw new Blocked("Outside configured origin");
  check?.(url);
  visited.add(url);
  const host = new URL(url).hostname;
  await requestSlot(host, s.gapMs);
  const response = await fetch(url, {
    headers: {
      ...headers,
      "User-Agent": agent
    },
    redirect: "manual",
    signal: AbortSignal.timeout(s.timeoutMs || 12000)
  });
  if ([301, 302, 303, 307, 308].includes(response.status)) {
    await response.body?.cancel();
    const target = redirectTarget(url, response.headers.get("location"), new URL(s.seed).origin, visited);
    // Validators belong to the original resource, not its redirect destination.
    return download(target, s, {}, check, visited);
  }
  if (response.status === 429 || response.status === 503) {
    const delay = retryAfter(response.headers.get("retry-after"));
    if (delay) await pool.query("UPDATE hosts SET next_at=greatest(next_at,clock_timestamp()+$2*interval '1 millisecond') WHERE host=$1", [host, delay]);
    await response.body?.cancel();
    throw Error("HTTP " + response.status + "; Retry-After ms=" + delay);
  }
  const reader = response.body?.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  if (reader) while (true) {
    const part = await reader.read();
    if (part.done) break;
    length += part.value.length;
    if (length > 5_000_000) {
      await reader.cancel();
      throw Error("Response exceeds 5 MB");
    }
    chunks.push(part.value);
  }
  return {
    url,
    status: response.status,
    headers: response.headers,
    text: Buffer.concat(chunks).toString("utf8")
  };
}
async function rules(s: Site) {
  const origin = new URL(s.seed).origin;
  const cached = (await pool.query("SELECT rules FROM robots_cache WHERE origin=$1 AND expires>now()", [origin])).rows[0];
  if (cached) return String(cached.rules);
  const r = await download(origin + "/robots.txt", s);
  let source = r.text;
  if (r.status === 404 || r.status === 410) source = "";else if (r.status === 401 || r.status === 403) source = "User-agent: *\nDisallow: /";else if (r.status !== 200) throw Error("Could not read robots.txt: HTTP " + r.status);
  await pool.query("INSERT INTO robots_cache VALUES($1,$2,now()+interval '1 hour') ON CONFLICT(origin) DO UPDATE SET rules=excluded.rules,expires=excluded.expires", [origin, source]);
  return source;
}
export async function getPage(url: string, s: Site, conditional: Record<string, string> = {}, diagnostic?: (data: { url: string; html: string; errors: string[] }) => Promise<void>) {
  if (!s.local && !process.env.CRAWLER_CONTACT) throw Error("Configure a contact address before crawling a public site");
  const robots = await rules(s);
  // The same effective interval is used for navigations and browser resources.
  s = { ...s, gapMs: Math.max(s.gapMs, crawlDelay(robots)) };
  if (!isAllowed(robots, url)) throw new Blocked("Disallowed by robots.txt");
  const check = (target: string) => {
    if (!isAllowed(robots, target)) throw new Blocked("Disallowed by robots.txt");
  };
  const r = await download(url, s, conditional, target => {
    check(target);
    if (!new RegExp(s.path).test(new URL(target).pathname)) throw new Blocked("Redirect outside configured path");
  });
  url = r.url;
  if (s.mode === "static" || s.browserPath && !new RegExp(s.browserPath).test(new URL(url).pathname) || r.status !== 200) return r;
  browser ??= await chromium.launch({
    executablePath: process.env.CHROME_PATH || "/usr/bin/chromium",
    args: ["--no-sandbox", "--disable-dev-shm-usage"]
  });
  const ctx = await browser.newContext({
    serviceWorkers: "block",
    userAgent: agent
  });
  let resourceError: unknown;
  const errors: string[] = [];
  const p = await ctx.newPage();
  p.on("pageerror", error => errors.push(String(error)));
  p.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  try {
    await ctx.route("**/*", async route => {
      const req = route.request(),
        target = req.url();
      try {
        if (!["document", "script", "xhr", "fetch"].includes(req.resourceType()) || req.method() !== "GET" || new URL(target).origin !== new URL(url).origin || !isAllowed(robots, target)) return await route.abort();
        const requestHeaders = req.headers();
        const forwarded: Record<string, string> = {};
        for (const key of ["accept", "x-requested-with"]) if (requestHeaders[key]) forwarded[key] = requestHeaders[key];
        const part = target === url && req.isNavigationRequest() ? r : await download(target, s, forwarded, check);
        if (part.status >= 400) errors.push(`HTTP ${part.status}: ${target}`);
        if (part.status >= 300 && part.status < 400) return await route.abort();
        await route.fulfill({
          status: part.status,
          contentType: part.headers.get("content-type") || "text/plain",
          body: part.text
        });
      } catch (e) {
        errors.push(`${target}: ${String(e)}`);
        resourceError = e;
        await route.abort().catch(() => {});
      }
    });
    await p.goto(url, {
      waitUntil: "load",
      timeout: 60000
    });
    if (s.ready) await p.locator(s.ready).first().waitFor({
      state: "attached",
        timeout: 45000
    });
    if (resourceError) throw resourceError;
    return {
      ...r,
      raw: r.text,
      text: await p.content()
    };
  } finally {
    try {
      if (diagnostic) await diagnostic({ url: p.url(), html: await p.content(), errors: errors.slice(0, 30) });
    } finally {
      await ctx.close();
    }
  }
}
