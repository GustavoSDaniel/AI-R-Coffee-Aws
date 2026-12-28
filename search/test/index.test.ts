import { test } from "node:test";
import assert from "node:assert/strict";
import { buildIndex } from "../src/index.js";
import type { SearchableProduct } from "../src/data.js";

function product(name: string, resumo: string): SearchableProduct {
  return {
    id: name,
    name,
    categoryName: "Café",
    resumoCurto: resumo,
    descricaoGeo: resumo,
    termosDeBusca: [],
    atributos: {},
    active: true,
  };
}

test("reutiliza vetores com o mesmo texto (idempotência)", async () => {
  const p = product("Café", "café moído");
  let calls = 0;
  const first = await buildIndex([p], null, async () => {
    calls++;
    return [3, 4];
  }, "m", 2);

  const second = await buildIndex([p], first, async () => {
    calls++;
    return [9, 9];
  }, "m", 2);

  assert.equal(calls, 1); // não chamou o embed de novo
  assert.deepEqual(second.products[0].vector, first.products[0].vector);
});

test("reembeda quando o texto muda", async () => {
  const p = product("Café", "café moído");
  let calls = 0;
  const first = await buildIndex([p], null, async () => {
    calls++;
    return [3, 4];
  }, "m", 2);

  await buildIndex(
    [{ ...p, resumoCurto: "café torrado" }],
    first,
    async () => {
      calls++;
      return [1, 1];
    },
    "m",
    2,
  );

  assert.equal(calls, 2);
});

test("vetor gravado é normalizado", async () => {
  const idx = await buildIndex([product("Café", "café")], null, async () => [3, 4], "m", 2);
  const v = idx.products[0].vector;
  const norm = Math.sqrt(v[0] ** 2 + v[1] ** 2);
  assert.ok(Math.abs(norm - 1) < 1e-9);
});

test("reembeda quando a dimensão muda", async () => {
  const p = product("Café", "café moído");
  let calls = 0;
  const first = await buildIndex([p], null, async () => {
    calls++;
    return [3, 4];
  }, "m", 2);

  const second = await buildIndex([p], first, async () => {
    calls++;
    return [1, 2, 3];
  }, "m", 3);

  assert.equal(calls, 2); // dimensão diferente → não reutiliza o vetor antigo
  assert.equal(second.products[0].vector.length, 3);
});
