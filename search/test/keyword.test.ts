import { test } from "node:test";
import assert from "node:assert/strict";
import { keywordScore } from "../src/keyword.js";
import { normalize, tokenize } from "../src/tokenize.js";

test("normalize remove acentos e minúsculas", () => {
  assert.equal(normalize("Café Torrado"), "cafe torrado");
});

test("tokenize quebra em tokens com >= 2 caracteres", () => {
  assert.deepEqual(tokenize("  Prensa   Francesa! "), ["prensa", "francesa"]);
});

test("tokenize descarta stopwords (de, para)", () => {
  assert.deepEqual(tokenize("fones de ouvido"), ["fones", "ouvido"]);
  assert.deepEqual(tokenize("ração para cachorro"), ["racao", "cachorro"]);
});

test("nome vale mais que termosDeBusca", () => {
  const s = keywordScore(
    "Prensa Francesa",
    "Prensa Francesa de Vidro",
    ["cafeteira", "prensa francesa"],
  );
  // "prensa" e "francesa" casam no nome (+2) e nos termos (+1) → 3 + 3
  assert.equal(s, 6);
});

test("termo de busca casa mesmo sem estar no nome", () => {
  const s = keywordScore("cafeteira", "Aeropress Original", ["cafeteira Aeropress"]);
  assert.equal(s, 1);
});

test("consulta sem correspondência pontua zero", () => {
  const s = keywordScore("impressora", "Prensa Francesa", ["cafeteira"]);
  assert.equal(s, 0);
});

test("expande sinônimos (inglês → português) na pontuação", () => {
  // "coffee" → "cafe" e "grinder" → "moedor": casa o nome "Moedor" e o termo "café".
  const s = keywordScore("coffee grinder", "Moedor Manual de Cerâmica", ["moedor de café"]);
  assert.ok(s > 0, "deveria casar por sinônimo/tradução");
});

test("não casa substring: 'racao' não deve casar 'decoracao'", () => {
  // Fora de domínio: "ração" é substring de "decoração" ("decor**ação**"), mas
  // são palavras diferentes — não pode pontuar.
  const s = keywordScore("ração para cachorro", "Pelúcia Grão de Café Kawaii", ["decoração café"]);
  assert.equal(s, 0);
});

test("tradução substitui o inglês: 'coffee' não casa 'coffee' literal", () => {
  // "coffee" → "cafe" (substituição, não soma). Um produto com "coffee" apenas no
  // nome e sem "cafe"/"moedor" nos termos não pontua pela palavra em inglês.
  const s = keywordScore("coffee grinder", "Irish Coffee Clássico", ["bebida quente"]);
  assert.equal(s, 0);
});

test("'coffee grinder' favorece o moedor sobre um drink com 'coffee' no nome", () => {
  const moedor = keywordScore("coffee grinder", "Moedor Manual de Cerâmica", ["moedor de café"]);
  const drink = keywordScore("coffee grinder", "Irish Coffee Clássico", ["café com whiskey"]);
  assert.ok(moedor > drink, "moedor deveria pontuar acima do drink");
});
