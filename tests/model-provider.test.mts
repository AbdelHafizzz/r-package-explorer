import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { OllamaProvider, createModelProvider } from "../src/model-provider.ts";

async function endpoint(body: unknown, run: (provider: OllamaProvider) => Promise<void>, status = 200) {
  const server = createServer((_req, res) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  try {
    await run(new OllamaProvider({ baseURL: `http://127.0.0.1:${address.port}` }));
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
}

test("embedding validates vector and preserves usage", async () => {
  await endpoint({ embeddings: [[0.1, -0.2]], prompt_eval_count: 4 }, async p => {
    assert.deepEqual(await p.embed("R package"), { vector: [0.1, -0.2], usage: { inputTokens: 4, outputTokens: undefined } });
  });
  for (const embeddings of [[], [[]], [["bad"]], [[1], [2]]]) {
    await endpoint({ embeddings }, async p => { await assert.rejects(p.embed("R package")); });
  }
});

test("generation and provider configuration fail closed", async () => {
  assert.throws(() => createModelProvider("unknown"), /Unsupported/);
  assert.throws(() => new OllamaProvider({ baseURL: "http://user:secret@localhost" }), /credentials/);
  await endpoint({ message: { content: "Grounded answer" }, eval_count: 3 }, async p => {
    assert.equal((await p.generate([{ role: "user", content: "Question" }])).text, "Grounded answer");
  });
  await endpoint({ message: { content: "" } }, async p => {
    await assert.rejects(p.generate([{ role: "user", content: "Question" }]), /empty generation/);
  });
});

test("HTTP failures omit provider body and already aborted requests stop", async () => {
  await endpoint({ secret: "private" }, async p => {
    await assert.rejects(p.embed("R package"), { message: "Model endpoint returned HTTP 503" });
  }, 503);
  await endpoint({}, async p => {
    await assert.rejects(p.embed("R package", AbortSignal.abort()), /abort/i);
  });
});

test("provider bounds response size", async () => {
  await endpoint({ message: { content: "x".repeat(4 * 1024 * 1024) } }, async p => {
    await assert.rejects(p.generate([{ role: "user", content: "Question" }]), /4 MiB/);
  });
});
