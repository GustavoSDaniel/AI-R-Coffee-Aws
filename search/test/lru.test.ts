import { test } from "node:test";
import assert from "node:assert/strict";
import { LruCache } from "../src/lru.js";

test("get/set e evicção LRU", () => {
  const c = new LruCache<string, number>(2);
  c.set("a", 1);
  c.set("b", 2);
  c.get("a"); // "a" vira o mais recente
  c.set("c", 3); // evicta "b" (menos recente)
  assert.equal(c.size, 2);
  assert.equal(c.has("a"), true);
  assert.equal(c.has("b"), false);
  assert.equal(c.get("c"), 3);
});

test("reinserir atualiza o valor sem duplicar", () => {
  const c = new LruCache<string, number>(2);
  c.set("a", 1);
  c.set("a", 2);
  assert.equal(c.size, 1);
  assert.equal(c.get("a"), 2);
});

test("capacidade inválida lança", () => {
  assert.throws(() => new LruCache(0));
});
