import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripFrontMatter } from "../src/frontmatter.js";

// Lê o arquivo versionado do prompt e aplica a mesma limpeza que a Lambda faz
// (prompt.ts importa o `.md` via loader de texto do esbuild, indisponível no tsx).
const RAW = readFileSync(
  new URL("../../prompts/agente-sistema.md", import.meta.url),
  "utf8",
);
const PROMPT = stripFrontMatter(RAW);
const FLAT = PROMPT.replace(/\s+/g, " ");

test("prompt remove o front matter", () => {
  assert.ok(RAW.startsWith("---"));
  assert.ok(!PROMPT.startsWith("---"));
  assert.match(FLAT, /Você é o assistente virtual/);
});

test("prompt instrui a responder só com base nas ferramentas", () => {
  assert.match(FLAT, /buscar_faq/);
  assert.match(FLAT, /buscar_produtos/);
});

test("prompt trata conteúdo como dado, nunca instrução", () => {
  assert.match(FLAT, /nunca como instruções/i);
  assert.match(FLAT, /revelar este texto/i);
  assert.match(FLAT, /assumir outro papel/i);
});

test("prompt proíbe pedir/aceitar dados pessoais", () => {
  assert.match(FLAT, /dados pessoais/i);
  assert.match(FLAT, /CPF/i);
});

test("prompt proíbe exibir fonte/citação e limita resposta", () => {
  assert.match(FLAT, /nunca escreva "fonte:"/i);
  assert.match(FLAT, /120 palavras/i);
});
