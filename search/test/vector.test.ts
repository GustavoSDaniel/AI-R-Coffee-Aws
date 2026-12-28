import { test } from "node:test";
import assert from "node:assert/strict";
import { cosine, dot, magnitude, normalize } from "../src/vector.js";

test("cosseno de vetores idênticos é 1", () => {
  assert.equal(cosine([1, 0, 0], [1, 0, 0]), 1);
});

test("cosseno de vetores ortogonais é 0", () => {
  assert.equal(cosine([1, 0], [0, 1]), 0);
});

test("cosseno é invariante à escala", () => {
  assert.ok(Math.abs(cosine([1, 2, 3], [2, 4, 6]) - 1) < 1e-9);
});

test("cosseno de vetor nulo é 0", () => {
  assert.equal(cosine([0, 0], [1, 2]), 0);
});

test("produto escalar", () => {
  assert.equal(dot([1, 2, 3], [4, 5, 6]), 32);
});

test("magnitude", () => {
  assert.ok(Math.abs(magnitude([3, 4]) - 5) < 1e-9);
});

test("normalize produz norma 1", () => {
  const v = normalize([3, 4]);
  assert.ok(Math.abs(magnitude(v) - 1) < 1e-9);
});

test("normalize de vetor nulo não quebra", () => {
  assert.deepEqual(normalize([0, 0]), [0, 0]);
});
