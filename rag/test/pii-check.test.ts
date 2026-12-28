import { test } from "node:test";
import assert from "node:assert/strict";
import { checkText, checkDir } from "../src/pii-check.js";
import { RAG_DOCS_DIR } from "../src/config.js";
import { writeCatalogDoc } from "../src/catalog.js";

test("detecta e-mail", () => {
  const findings = checkText("contato: fulano@exemplo.com.br");
  assert.ok(findings.some((f) => f.rule === "email"));
});

test("detecta telefone BR com DDD (fixo e móvel)", () => {
  assert.ok(checkText("ligue (11) 99999-9999").some((f) => f.rule === "telefone-br"));
  assert.ok(checkText("ligue 11 3456-7890").some((f) => f.rule === "telefone-br"));
  assert.ok(checkText("+55 21 99888-7777").some((f) => f.rule === "telefone-br"));
});

test("detecta CPF, CNPJ e CEP formatados", () => {
  assert.ok(checkText("CPF 123.456.789-09").some((f) => f.rule === "cpf"));
  assert.ok(checkText("CNPJ 12.345.678/0001-90").some((f) => f.rule === "cnpj"));
  assert.ok(checkText("CEP 01310-100").some((f) => f.rule === "cep"));
});

test("detecta chaves e segredos", () => {
  assert.ok(checkText("sk_live_1234567890abcdefghij").some((f) => f.rule === "chave-stripe"));
  assert.ok(checkText("rk_test_1234567890abcdefghij").some((f) => f.rule === "chave-stripe"));
  assert.ok(checkText("whsec_1234567890abcdefghij").some((f) => f.rule === "webhook-secret"));
  assert.ok(checkText("AKIAIOSFODNN7EXAMPLE").some((f) => f.rule === "chave-aws"));
});

test("não dispara em conteúdo benigno (datas, medidas, preços)", () => {
  const benign =
    "revisao: 2026-12-24 — Prensa Francesa de 600ml por 149.90; tamper 58mm; " +
    "proporção de 1 para 15; 30 horas de queima; 20% de sobreposição; 350ml; 0.1g.";
  assert.deepEqual(checkText(benign), []);
});

test("documentos reais de rag-docs/ não contêm PII", () => {
  writeCatalogDoc(); // garante que o catálogo gerado também é varrido
  assert.deepEqual(checkDir(RAG_DOCS_DIR), []);
});
