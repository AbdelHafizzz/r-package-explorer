import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
export type Content = {
  title: string;
  blocks: Record<string, unknown>[];
  fields: Record<string, string>;
  links: {
    target: string;
    text: string;
  }[];
};
export function contentHash(doc: Content) {
  return createHash("sha256").update(JSON.stringify([doc.title, doc.blocks, doc.fields, doc.links])).digest("hex");
}
export function extract(html: string, url: string): Promise<Content> {
  return new Promise((resolve, reject) => {
    const p = spawn("python3", ["scripts/extract.py"], {
      stdio: ["pipe", "pipe", "pipe"]
    });
    let out = "",
      err = "";
    p.stdout.on("data", s => out += s);
    p.stderr.on("data", s => err += s);
    p.on("error", reject);
    p.stdin.on("error", reject);
    p.on("close", code => {
      if (code) return reject(new Error(err.trim() || "Invalid document"));
      try {
        resolve(JSON.parse(out));
      } catch (e) {
        reject(e);
      }
    });
    p.stdin.end(JSON.stringify({
      html,
      url
    }));
  });
}
export function searchableText(doc: Content): string {
  const values: unknown[] = [doc.title, ...Object.values(doc.fields)];
  for (const block of doc.blocks) {
    if (typeof block.text === "string") values.push(block.text);
    if (Array.isArray(block.items)) values.push(...block.items);
    if (Array.isArray(block.rows)) values.push(...block.rows.flat());
  }
  return values.filter(v => typeof v === "string").join(" ");
}
