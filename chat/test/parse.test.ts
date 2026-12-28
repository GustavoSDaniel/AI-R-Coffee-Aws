import { test } from "node:test";
import assert from "node:assert/strict";
import { detectRefusal, extractFinalAnswer, extractJson, normalizeSourceTitle, stripFabricatedSources, stripSourceClause } from "../src/parse.js";

test("extrai JSON válido simples", () => {
  const j = extractJson('{"answer":"oi","refused":false}');
  assert.deepEqual(j, { answer: "oi", refused: false });
});

test("extrai JSON dentro de fences de código", () => {
  const j = extractJson('```json\n{"answer":"oi","refused":false}\n```');
  assert.deepEqual(j, { answer: "oi", refused: false });
});

test("extrai JSON misturado a texto antes/depois", () => {
  const j = extractJson('Resposta: {"answer":"oi","refused":false} fim');
  assert.deepEqual(j, { answer: "oi", refused: false });
});

test("retorna null para texto sem JSON", () => {
  assert.equal(extractJson("apenas texto"), null);
});

test("resposta final usa JSON quando presente", () => {
  const r = extractFinalAnswer('{"answer":"Olá!","refused":false}');
  assert.deepEqual(r, { answer: "Olá!", refused: false });
});

test("resposta final degrada para texto puro sem JSON", () => {
  const r = extractFinalAnswer("Apenas uma resposta em texto.");
  assert.deepEqual(r, { answer: "Apenas uma resposta em texto.", refused: false });
});

test("resposta final detecta recusa por marcador", () => {
  const r = extractFinalAnswer("[recusado] Não posso ajudar com isso.");
  assert.equal(r.refused, true);
});

test("resposta final detecta recusa por frase", () => {
  const r = extractFinalAnswer("Não tenho acesso a pedidos.");
  assert.equal(r.refused, true);
});

test("resposta final preserva marcação HTML como texto (não interpreta)", () => {
  const r = extractFinalAnswer('{"answer":"<img onerror=alert(1)>","refused":false}');
  assert.equal(r.answer, "<img onerror=alert(1)>");
});

test("detectRefusal não dispara para resposta normal", () => {
  assert.equal(detectRefusal("O preço é R$ 120,00."), false);
});

test("stripSourceClause remove linha final 'Fonte:' fabricada", () => {
  assert.equal(
    stripSourceClause("Não posso fornecer isso.\nFonte: política-de-privacidade"),
    "Não posso fornecer isso.",
  );
});

test("stripSourceClause remove 'Fonte:' mesmo com linhas em branco à direita", () => {
  assert.equal(
    stripSourceClause("Fora de escopo.\n\nFonte: Não aplicável\n\n"),
    "Fora de escopo.",
  );
});

test("stripSourceClause não altera resposta sem 'Fonte:'", () => {
  assert.equal(stripSourceClause("Apenas uma resposta."), "Apenas uma resposta.");
});

test("stripSourceClause não remove 'Fonte:' que não está na última linha", () => {
  const txt = "Fonte: guia-de-cafes\nPasso 1: moer.";
  assert.equal(stripSourceClause(txt), txt);
});

test("stripSourceClause remove 'Fonte:' inline no fim da última linha", () => {
  assert.equal(
    stripSourceClause("Para mais informações, consulte a política de privacidade. Fonte: <título>"),
    "Para mais informações, consulte a política de privacidade.",
  );
});

test("stripSourceClause remove 'Fonte:' mesmo quando o título confere com uma fonte real", () => {
  // As fontes não são mais exibidas, então a cláusula é descartada incondicionalmente.
  assert.equal(
    stripSourceClause("A política de trocas ainda não foi definida. Fonte: Trocas e devoluções"),
    "A política de trocas ainda não foi definida.",
  );
});

test("stripSourceClause remove 'Fonte:' vazio", () => {
  assert.equal(
    stripSourceClause("Resposta. Fonte:"),
    "Resposta.",
  );
});

test("normalizeSourceTitle iguala slug e título humano (acentos/caixa)", () => {
  assert.equal(normalizeSourceTitle("sobre-a-loja"), "sobre a loja");
  assert.equal(normalizeSourceTitle("Sobre a loja"), "sobre a loja");
  assert.equal(normalizeSourceTitle("Trocas e devoluções"), "trocas e devolucoes");
  assert.equal(normalizeSourceTitle("<não aplicável>"), "nao aplicavel");
});

test("stripFabricatedSources mantém citação válida", () => {
  assert.equal(
    stripFabricatedSources(
      "Você compra pelo botão de compra. Fonte: compras-e-pagamento",
      ["compras-e-pagamento"],
    ),
    "Você compra pelo botão de compra. Fonte: compras-e-pagamento",
  );
});

test("stripFabricatedSources reconhece título humano via normalização", () => {
  assert.equal(
    stripFabricatedSources("Resposta. Fonte: Sobre a loja", ["sobre-a-loja"]),
    "Resposta. Fonte: Sobre a loja",
  );
});

test("stripFabricatedSources remove 'Fonte: <não aplicável>'", () => {
  assert.equal(
    stripFabricatedSources(
      "Não encontrei essa informação.\nFonte: <não aplicável>",
      ["sobre-a-loja", "compras-e-pagamento"],
    ),
    "Não encontrei essa informação.",
  );
});

test("stripFabricatedSources remove 'Fonte: <título>'", () => {
  assert.equal(
    stripFabricatedSources("Recuso.\nFonte: <título>", ["sobre-a-loja"]),
    "Recuso.",
  );
});

test("stripFabricatedSources remove 'Fonte: política-de-privacidade'", () => {
  assert.equal(
    stripFabricatedSources(
      "Não posso fornecer isso.\nFonte: política-de-privacidade",
      ["sobre-a-loja"],
    ),
    "Não posso fornecer isso.",
  );
});

test("stripFabricatedSources não altera resposta sem 'Fonte:'", () => {
  assert.equal(
    stripFabricatedSources("Apenas uma resposta.", []),
    "Apenas uma resposta.",
  );
});

test("stripFabricatedSources remove toda citação quando a lista é vazia (recusa)", () => {
  assert.equal(
    stripFabricatedSources("Não posso ajudar.\nFonte: sobre-a-loja", []),
    "Não posso ajudar.",
  );
});

