import { test } from "node:test";
import assert from "node:assert/strict";
import { detectPriceOrder, detectRecommendationIntent, createBuscarProdutos } from "../src/tools.js";
import { productsByPrice } from "../src/catalog.js";
import type { SearchEngine } from "../../search/src/engine.js";

const num = (s: string) => Number(s.replace(",", "."));

test("detectPriceOrder reconhece intenções de preço", () => {
  assert.equal(detectPriceOrder("quais os itens mais baratos"), "asc");
  assert.equal(detectPriceOrder("produto mais barato"), "asc");
  assert.equal(detectPriceOrder("itens baratos"), "asc");
  assert.equal(detectPriceOrder("menor preço da loja"), "asc");
  assert.equal(detectPriceOrder("mais em conta"), "asc");
  assert.equal(detectPriceOrder("qual o item mais caro"), "desc");
  assert.equal(detectPriceOrder("maior preço"), "desc");
  assert.equal(detectPriceOrder("moedor manual"), null);
  assert.equal(detectPriceOrder("presente para quem ama café"), null);
});

test("productsByPrice ordena por preço (asc e desc)", () => {
  const asc = productsByPrice(true, 25);
  const desc = productsByPrice(false, 25);
  assert.equal(asc.length, 25);
  assert.equal(desc.length, 25);

  for (let i = 1; i < asc.length; i++) {
    assert.ok(num(asc[i - 1].price) <= num(asc[i].price));
  }
  for (let i = 1; i < desc.length; i++) {
    assert.ok(num(desc[i - 1].price) >= num(desc[i].price));
  }
  // o mais barato é o primeiro do asc e o último do desc
  assert.equal(asc[0].id, desc[desc.length - 1].id);
});

test("buscar_produtos usa ordenação por preço sem chamar a busca", async () => {
  let searched = false;
  const engine = {
    async search() {
      searched = true;
      throw new Error("não deveria buscar por relevância");
    },
  } as unknown as SearchEngine;

  const buscarProdutos = createBuscarProdutos(engine, 5);
  const res = await buscarProdutos("itens mais baratos");

  assert.equal(searched, false);
  assert.equal(res.produtos.length, 5);
  for (let i = 1; i < res.produtos.length; i++) {
    assert.ok(num(res.produtos[i - 1].price) <= num(res.produtos[i].price));
  }
});

test("detectRecommendationIntent reconhece pedidos de presente/recomendação", () => {
  assert.equal(detectRecommendationIntent("me recomenda um presente para quem ama café"), true);
  assert.equal(detectRecommendationIntent("sugestão de presente"), true);
  assert.equal(detectRecommendationIntent("dica de café"), true);
  assert.equal(detectRecommendationIntent("quais os itens mais baratos"), false);
  assert.equal(detectRecommendationIntent("tem balança?"), false);
});

test("buscar_produtos cai na busca híbrida para consulta sem preço", async () => {
  let received = "";
  const engine = {
    async search(q: string) {
      received = q;
      return { results: [], mode: "hybrid" };
    },
  } as unknown as SearchEngine;

  const buscarProdutos = createBuscarProdutos(engine, 5);
  const res = await buscarProdutos("moedor manual");

  assert.equal(received, "moedor manual");
  assert.deepEqual(res.produtos, []);
});
