import { test } from "node:test";
import assert from "node:assert/strict";
import { embeddingInput, validateModelRequest } from "../src/phase2-jobs.ts";
import { hashModelInput } from "../src/model-provider.ts";

test("model identities ignore object property order but retain configuration and array order", () => {
  assert.equal(hashModelInput({ text: "a", config: { x: 1, y: 2 } }), hashModelInput({ config: { y: 2, x: 1 }, text: "a" }));
  assert.notEqual(hashModelInput({ revision: 1 }), hashModelInput({ revision: 2 }));
  assert.notEqual(hashModelInput([1, 2]), hashModelInput([2, 1]));
});
test("queue payloads reject unsupported operations and malformed inputs before enqueue", () => {
  assert.throws(() => validateModelRequest("unknown", {}));
  assert.throws(() => validateModelRequest("embed_query", { text: " " }));
  assert.throws(() => validateModelRequest("answer", { messages: [{ role: "tool", content: "x" }] }));
  assert.throws(() => validateModelRequest("index_page", { pageId: "1", configHash: "invalid" }));
  assert.throws(() => validateModelRequest("extract_chunk", { chunkId: "wrong" }));
  validateModelRequest("embed_query", { text: "hello" });
  validateModelRequest("answer", { messages: [{ role: "user", content: "hello" }] });
  validateModelRequest("index_page", { pageId: "1", configHash: "a".repeat(64) });
});

test("query and document embeddings use model-specific prefixes and separate cache inputs", () => {
  assert.equal(embeddingInput("nomic-embed-text", "R package", "embed_query"), "search_query: R package");
  assert.equal(embeddingInput("nomic-embed-text", "R package", "embed_chunk"), "search_document: R package");
  assert.equal(embeddingInput("mxbai-embed-large", "R package", "embed_chunk"), "R package");
  assert.match(embeddingInput("mxbai-embed-large", "R package", "embed_query"), /^Represent this sentence/);
});
