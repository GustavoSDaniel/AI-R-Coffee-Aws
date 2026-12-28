/**
 * Testes do schema `ProductEnrichment` (forma/validação Zod). Sem Bedrock.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { ProductEnrichmentSchema } from "../src/schema.js";
import { cappuccinoSource, makeGoodEnrichment } from "./fixtures.js";

test("aceita um enriquecimento válido", () => {
  const result = ProductEnrichmentSchema.safeParse(
    makeGoodEnrichment(cappuccinoSource)
  );
  assert.equal(result.success, true);
});

test("rejeita resumoCurto com mais de 160 caracteres", () => {
  const enr = makeGoodEnrichment(cappuccinoSource);
  enr.resumoCurto = "x".repeat(161);
  const result = ProductEnrichmentSchema.safeParse(enr);
  assert.equal(result.success, false);
});

test("rejeita perguntasFrequentes com quantidade diferente de 3", () => {
  const enr = makeGoodEnrichment(cappuccinoSource);
  enr.perguntasFrequentes = enr.perguntasFrequentes.slice(0, 2);
  const result = ProductEnrichmentSchema.safeParse(enr);
  assert.equal(result.success, false);
});

test("rejeita metadados.geradoPorIA diferente de true", () => {
  const enr = makeGoodEnrichment(cappuccinoSource);
  // @ts-expect-error — forçando valor inválido no teste
  enr.metadados.geradoPorIA = false;
  const result = ProductEnrichmentSchema.safeParse(enr);
  assert.equal(result.success, false);
});

test("rejeita produtoId fora do formato UUID", () => {
  const enr = makeGoodEnrichment(cappuccinoSource);
  enr.produtoId = "nao-e-uuid";
  const result = ProductEnrichmentSchema.safeParse(enr);
  assert.equal(result.success, false);
});

test("rejeita atributo com valor que não é string nem null", () => {
  const enr = makeGoodEnrichment(cappuccinoSource);
  // @ts-expect-error — forçando valor inválido no teste
  enr.atributos.preco = 16.5;
  const result = ProductEnrichmentSchema.safeParse(enr);
  assert.equal(result.success, false);
});

test("rejeita FAQ com resposta sentinela ('null')", () => {
  const enr = makeGoodEnrichment(cappuccinoSource);
  enr.perguntasFrequentes[0].resposta = "null";
  const result = ProductEnrichmentSchema.safeParse(enr);
  assert.equal(result.success, false);
});
