import { test } from "node:test";
import assert from "node:assert/strict";
import { buildProductText } from "../src/text.js";
import type { SearchableProduct } from "../src/data.js";

function product(overrides: Partial<SearchableProduct> = {}): SearchableProduct {
  return {
    id: "1",
    name: "Aeropress Original",
    categoryName: "Acessórios",
    resumoCurto: "Cafeteira de imersão e pressão",
    descricaoGeo: "Faz café em qualquer lugar.",
    termosDeBusca: ["cafeteira Aeropress"],
    atributos: {
      preco: "320.00",
      categoria: "Acessórios",
      material: "plástico",
      unidadeMedida: "UN",
      capacidade: null,
    },
    active: true,
    ...overrides,
  };
}

test("inclui nome, categoria, resumo, descrição, termos e atributos", () => {
  const t = buildProductText(product());
  assert.ok(t.includes("Aeropress Original"));
  assert.ok(t.includes("Acessórios"));
  assert.ok(t.includes("cafeteira Aeropress"));
  assert.ok(t.includes("material: plástico"));
});

test("não inclui preço nem estoque", () => {
  const t = buildProductText(product());
  assert.ok(!t.includes("320.00"));
  assert.ok(!t.includes("preco"));
  assert.ok(!t.includes("estoque"));
});

test("categoria não aparece duplicada (descartada de atributos)", () => {
  const t = buildProductText(product());
  const occurrences = t.split("Acessórios").length - 1;
  assert.equal(occurrences, 1);
});

test("atributo nulo ou vazio não entra", () => {
  const t = buildProductText(
    product({ atributos: { preco: "320.00", capacidade: null, origem: "" } }),
  );
  assert.ok(!t.includes("capacidade"));
  assert.ok(!t.includes("origem"));
});
