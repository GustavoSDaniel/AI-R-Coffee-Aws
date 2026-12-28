import { test } from "node:test";
import assert from "node:assert/strict";
import { runSearch } from "../src/search.js";
import type { ProductEmbedding } from "../src/types.js";

const products: ProductEmbedding[] = [
  { id: "a", name: "Moedor Manual", terms: ["moedor de café"], textHash: "a", vector: [1, 0] },
];

const opts = {
  minRelevanceCosine: 0.2,
  semanticRankThreshold: 0.25,
  rrfK: 60,
  limit: 5,
  embedTimeoutMs: 50,
};

test("cai para keyword-fallback quando o embedding falha", async () => {
  const out = await runSearch("moedor", products, opts, async () => {
    throw new Error("boom");
  });
  assert.equal(out.mode, "keyword-fallback");
  assert.equal(out.results[0].id, "a");
});

test("cai para keyword-fallback quando o embedding estoura o timeout", async () => {
  const out = await runSearch(
    "moedor",
    products,
    opts,
    async () => new Promise<number[]>(() => {}),
  );
  assert.equal(out.mode, "keyword-fallback");
  assert.equal(out.results[0].id, "a");
});

test("usa híbrido quando o embedding funciona", async () => {
  const out = await runSearch("moedor", products, opts, async () => [1, 0]);
  assert.equal(out.mode, "hybrid");
  assert.equal(out.results[0].id, "a");
});
