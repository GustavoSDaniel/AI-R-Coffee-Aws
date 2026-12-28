/**
 * Testes do grounding check: números/unidades/atributos factuais devem existir
 * na ficha; divergências são reprovadas e logadas. Sem Bedrock.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkGrounding } from "../src/grounding.js";
import {
  cappuccinoSource,
  tamperSource,
  makeGoodEnrichment,
  makeHallucinatedEnrichment,
} from "./fixtures.js";

test("aprova saída 100% fundamentada na ficha", () => {
  const result = checkGrounding(
    cappuccinoSource,
    makeGoodEnrichment(cappuccinoSource)
  );
  assert.equal(result.grounded, true);
  assert.deepEqual(result.findings, []);
});

test("aceita preço reformatado ('16,50') como fundamentado no preço da ficha", () => {
  const enr = makeGoodEnrichment(cappuccinoSource);
  enr.descricaoGeo =
    "Cappuccino de avelã com café, leite e espuma. Serve com muito sabor.";
  enr.perguntasFrequentes[0].resposta = "O preço é R$ 16,50.";
  const result = checkGrounding(cappuccinoSource, enr);
  assert.equal(result.grounded, true);
});

test("reprova atributo factual inventado (peso '250g')", () => {
  const result = checkGrounding(
    cappuccinoSource,
    makeHallucinatedEnrichment(cappuccinoSource)
  );
  assert.equal(result.grounded, false);
  const peso = result.findings.find((f) => f.field === "atributos.peso");
  assert.ok(peso, "deve haver finding para atributos.peso");
  assert.match(peso.token, /250/);
});

test("reprova origem inventada", () => {
  const result = checkGrounding(
    cappuccinoSource,
    makeHallucinatedEnrichment(cappuccinoSource)
  );
  const origem = result.findings.find((f) => f.field === "atributos.origem");
  assert.ok(origem, "deve haver finding para atributos.origem");
  assert.match(origem.token, /Serra da Mantiqueira/);
});

test("reprova número inventado no texto (500ml / 3 minutos)", () => {
  const result = checkGrounding(
    cappuccinoSource,
    makeHallucinatedEnrichment(cappuccinoSource)
  );
  const numbers = result.findings.filter((f) => /500|3/.test(f.token));
  assert.ok(
    numbers.length >= 2,
    "deve reprovar os números 500 (descricaoGeo) e 3 (usosSugeridos)"
  );
});

test("não reprova números em termosDeBusca (isento — sinônimos de busca)", () => {
  const enr = makeGoodEnrichment(cappuccinoSource);
  enr.termosDeBusca = ["cappuccino 200ml", "bebida 400ml"];
  const result = checkGrounding(cappuccinoSource, enr);
  assert.equal(result.grounded, true);
});

test("ignora o placeholder de estoque (999999) como dado factual", () => {
  const enr = makeGoodEnrichment(cappuccinoSource);
  enr.perguntasFrequentes[0].resposta = "Temos 999999 unidades em estoque.";
  const result = checkGrounding(cappuccinoSource, enr);
  assert.equal(result.grounded, false);
  assert.ok(result.findings.some((f) => f.token === "999999"));
});

test("aprova atributo material multi-parte quando cada parte está na ficha", () => {
  const enr = makeGoodEnrichment(tamperSource);
  enr.atributos.material = "Madeira nobre e inox flat";
  const result = checkGrounding(tamperSource, enr);
  assert.equal(result.grounded, true);
});

test("reprova atributo material multi-parte com palavra fora da ficha", () => {
  const enr = makeGoodEnrichment(tamperSource);
  enr.atributos.material = "Madeira nobre e aço inox";
  const result = checkGrounding(tamperSource, enr);
  assert.equal(result.grounded, false);
  const m = result.findings.find((f) => f.field === "atributos.material");
  assert.ok(m, "deve reprovar material com 'aço' fora da ficha");
});
