import { test } from "node:test";
import assert from "node:assert/strict";
import { hybridSearch, keywordFallback } from "../src/hybrid.js";
import type { ProductEmbedding } from "../src/types.js";

function prod(
  id: string,
  name: string,
  terms: string[],
  vector: number[],
): ProductEmbedding {
  return { id, name, terms, textHash: id, vector };
}

const products = [
  prod("a", "Prensa Francesa de Vidro", ["cafeteira"], [1, 0]),
  prod("b", "Moedor Manual de Cerâmica", ["moedor de café"], [0, 1]),
  prod("c", "Caneca Capivara Barista", ["caneca"], [1, 1]),
];

test("ranqueia o produto mais parecido no topo", () => {
  const out = hybridSearch([1, 0], "prensa francesa", products, {
    minRelevanceCosine: 0.2,
    semanticRankThreshold: 0.25,
    rrfK: 60,
    limit: 5,
  });
  assert.equal(out.mode, "hybrid");
  assert.equal(out.results[0].id, "a");
});

test("descarta fora de domínio (cosseno baixo e sem keyword)", () => {
  // Cosseno negativo com todos; "impressora laser" não casa nenhuma keyword.
  const out = hybridSearch([-1, -1], "impressora laser", products, {
    minRelevanceCosine: 0.2,
    semanticRankThreshold: 0.25,
    rrfK: 60,
    limit: 5,
  });
  assert.equal(out.results.length, 0);
});

test("keywordFallback filtra score > 0 e marca o mode", () => {
  const out = keywordFallback("moedor", products, 5);
  assert.equal(out.mode, "keyword-fallback");
  assert.equal(out.results.length, 1);
  assert.equal(out.results[0].id, "b");
});
