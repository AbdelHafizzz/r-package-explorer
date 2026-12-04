import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { createServer, type ServerResponse } from "node:http";
const port = Number(process.env.PORT ?? 8081);
const catalogSize = 520;
const pageSize = 20;
const pageCount = catalogSize / pageSize;
const throttledRuns = new Set<string>();
function html(response: ServerResponse, title: string, body: string) {
  response.writeHead(200, {
    "Content-Type": "text/html; charset=utf-8"
  });
  response.end(`<!doctype html><html lang="en"><head><title>${title}</title></head><body><main><h1>${title}</h1>${body}</main></body></html>`);
}
function productName(id: number) {
  const packages = ["Regression Tools", "Data Tables", "Chart Helpers", "Statistics Toolkit"];
  return `${packages[(id - 1) % packages.length]} #${id}`;
}
const revisionFile = new URL("./revision.txt", import.meta.url);
const server = createServer((request, response) => {
  const url = new URL(request.url ?? "/", "http://localhost");
  console.log(new Date().toISOString(), request.method, url.pathname + url.search);
  if (url.pathname === "/robots.txt") {
    response.writeHead(200, {
      "Content-Type": "text/plain"
    });
    response.end("User-agent: *\nDisallow: /private/\n");
    return;
  }
  if (url.pathname === "/" || url.pathname === "/catalog") {
    const page = Number(url.searchParams.get("page") ?? 1);
    if (Number.isInteger(page) && page >= 1 && page <= pageCount) {
      const start = (page - 1) * pageSize + 1;
      const links = Array.from({
        length: pageSize
      }, (_, i) => {
        const id = start + i;
        return `<li><a href="/products/${id}">${productName(id)}</a></li>`;
      });
      const next = page < pageCount ? `<a rel="next" href="/catalog?page=${page + 1}">Next page</a>` : "";
      html(response, `Demo package catalog, page ${page}`, `<ul>${links.join("")}</ul>${next}`);
      return;
    }
  }
  if (url.pathname === "/rendered") {
    response.setHeader("Content-Type", "text/html");
    response.end(`<!doctype html><title>Rendered package</title><main></main><script>document.querySelector("main").innerHTML='<h1 data-ready>Rendered regression package</h1><p>Tools for regression analysis.</p>';</script>`);
    return;
  }
  if (url.pathname === "/demo/index") {
    const run = Date.now();
    html(response, "Reliability lab", `<p>Controlled responses</p><a href="/demo/slow">Timeout</a><a href="/demo/throttle?run=${run}">Throttled documentation server</a><a href="/demo/unavailable">Permanent failure</a>`);
    return;
  }
  const product = /^\/products\/([1-9]\d*)$/.exec(url.pathname);
  if (product && Number(product[1]) <= catalogSize) {
    const id = Number(product[1]);
    const revision = id === 1 ? readFileSync(revisionFile, "utf8").trim() : "1";
    if (revision === "removed") {
      response.writeHead(410);
      response.end();
      return;
    }
    const etag = '"' + createHash("sha256").update("package-demo-v2:" + id + ":" + revision).digest("hex") + '"';
    response.setHeader("ETag", etag);
    if (request.headers["if-none-match"] === etag) {
      response.writeHead(304);
      response.end();
      return;
    }
    html(response, productName(id), `<p>Synthetic package sample ${id}. Revision ${revision.replace(/[^a-zA-Z0-9 ._-]/g, "")}.</p><table><tr><th>Version</th><th>License</th></tr><tr><td>1.0.${id % 25}</td><td>MIT</td></tr></table>`);
    return;
  }

  // Each run key gets exactly one 429. A fresh key starts a fresh demo.
  if (url.pathname === "/demo/throttle") {
    const run = url.searchParams.get("run") ?? "default";
    if (!throttledRuns.has(run)) {
      throttledRuns.add(run);
      response.writeHead(429, {
        "Retry-After": "3"
      });
      response.end("Retry in three seconds.");
      return;
    }
    html(response, "Recovered supplier", "<p>Catalog available.</p>");
    return;
  }
  if (url.pathname === "/demo/slow") {
    const timer = setTimeout(() => html(response, "Slow supplier", "<p>Response after five seconds.</p>"), 5000);
    response.on("close", () => clearTimeout(timer));
    return;
  }
  if (url.pathname === "/demo/unavailable") {
    response.writeHead(503);
    response.end("Supplier unavailable.");
    return;
  }
  response.writeHead(404);
  response.end("Page not found.");
});
server.listen(port, () => {
  const address = server.address();
  if (address && typeof address === "object") console.log("Package test site listening on port", address.port);
});
