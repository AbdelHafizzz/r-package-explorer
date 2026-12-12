import { hashModelInput } from "./model-provider.ts";
import type { Content } from "./document.ts";

// Character budgets are deterministic across machines/tokenizer revisions.
export const chunkSettings = {
  compact: { version: "blocks-v1", maxChars: 1600, overlapChars: 200 },
  broad: { version: "blocks-v1", maxChars: 3200, overlapChars: 400 }
} as const;
export type ChunkSettings = { version: string; maxChars: number; overlapChars: number };
type Span = { locator: (string | number)[]; start: number; end: number };
type Unit = { text: string; span: Span };
export type Chunk = { content: string; contentHash: string; headingPath: string[];
  sourceLocator: { url: string; spans: Span[]; oversized: boolean } };

export function eligiblePackage(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" || u.port || u.username || u.password || u.search || u.hash) return null;
    const patterns: Record<string, RegExp> = {
      "cran.r-project.org": /^\/web\/packages\/([A-Za-z][A-Za-z0-9.]*)\/index\.html$/,
      "rdrr.io": /^\/cran\/([A-Za-z][A-Za-z0-9.]*)\/$/,
      "r-pkg.org": /^\/pkg\/([A-Za-z][A-Za-z0-9.]*)$/
    };
    return patterns[u.hostname]?.exec(u.pathname)?.[1] ?? null;
  } catch { return null; }
}

export function authorMentions(doc: Content) {
  return ["author", "authors"].filter(key => doc.fields[key]).map(key =>
    ({ value: doc.fields[key], locator: ["fields", key], normalizedField: "author" }));
}

export function chunkDocument(doc: Content, url: string, config: ChunkSettings): Chunk[] {
  if (config.version !== "blocks-v1" || config.maxChars < 100 || config.overlapChars < 0 ||
      config.overlapChars >= config.maxChars) throw new Error("Invalid chunk settings");
  const chunks: Chunk[] = [];
  let headings: { level: number; text: string }[] = [], units: Unit[] = [], skippedLevel = 0;
  const size = (items: Unit[]) => items.map(u => u.text).join("\n").length;
  const flush = (overlap = false) => {
    if (!units.length) return;
    const content = units.map(u => u.text).join("\n");
    chunks.push({ content, contentHash: hashModelInput(content), headingPath: headings.map(h => h.text),
      sourceLocator: { url, spans: units.map(u => u.span), oversized: content.length > config.maxChars } });
    const tail: Unit[] = [];
    if (overlap) for (let i = units.length - 1; i >= 0; i--) {
      if (size([units[i], ...tail]) > config.overlapChars) break;
      tail.unshift(units[i]);
    }
    units = tail;
  };
  const add = (text: string, locator: (string | number)[], atomic = false, pre = false) => {
    if (!text.trim()) return;
    // Table rows stay atomic. Long code blocks split at lines before whitespace.
    const sentences = atomic || (pre && text.length <= config.maxChars) ? [text] :
      pre ? text.match(/[^\n]*\n|[^\n]+$/g) || [text] : text.match(/[\s\S]+?(?:[.!?]+(?=\s|$)|$)/g) || [text];
    const parts: string[] = [];
    for (let sentence of sentences) {
      // Long dependency lists have no sentence boundaries. Fall back to whitespace,
      // retaining every character and exact offsets. Atomic table rows never enter here.
      while (!atomic && sentence.length > config.maxChars) {
        let cut = sentence.lastIndexOf(" ", config.maxChars);
        if (cut < 1) cut = config.maxChars;
        parts.push(sentence.slice(0,cut)); sentence = sentence.slice(cut);
      }
      if (sentence) parts.push(sentence);
    }
    let offset = 0;
    for (const part of parts) {
      const start = text.indexOf(part, offset); offset = start + part.length;
      const unit = { text: part, span: { locator, start, end: offset } };
      if (units.length && size([...units, unit]) > config.maxChars) {
        flush(true);
        if (size([...units, unit]) > config.maxChars) units = [];
      }
      units.push(unit);
      if (part.length > config.maxChars) flush();
    }
  };
  doc.blocks.forEach((block, index) => {
    const type = String(block.type), text = typeof block.text === "string" ? block.text : "";
    if (/^h[1-6]$/.test(type)) {
      const level = Number(type[1]);
      flush();
      if (new URL(url).hostname === "r-pkg.org" && ["R links", "R documentation", "CRAN links", "METACRAN stuff"].includes(text.trim())) {
        skippedLevel = level; return;
      }
      if (skippedLevel && level > skippedLevel) return;
      skippedLevel = 0;
      headings = headings.filter(h => h.level < level);
      headings.push({ level, text });
    }
    if (skippedLevel) return;
    if (new URL(url).hostname === "r-pkg.org" && text.startsWith("REMOVE THIS Copy to clipboard")) return;
    if (new URL(url).hostname === "r-pkg.org" && text === "It appears you don't have a PDF plugin for this browser. You can click here to download the reference manual.") return;
    if (Array.isArray(block.rows)) block.rows.forEach((row, rowIndex) => {
      if (Array.isArray(row)) add(row.join(" | "), ["blocks", index, "rows", rowIndex], true);
    });
    else if (Array.isArray(block.items)) block.items.forEach((item, itemIndex) =>
      add(String(item), ["blocks", index, "items", itemIndex]));
    else add(text, ["blocks", index, "text"], false, type === "pre");
  });
  flush();
  return chunks;
}
