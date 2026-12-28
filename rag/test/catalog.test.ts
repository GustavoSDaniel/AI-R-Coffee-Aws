import { test } from "node:test";
import assert from "node:assert/strict";
import { generateCatalogMarkdown } from "../src/catalog.js";
import { checkText } from "../src/pii-check.js";

test("gera as 3 categorias", () => {
  const md = generateCatalogMarkdown("2026-12-24");
  assert.ok(md.includes("## Café"));
  assert.ok(md.includes("## Acessórios"));
  assert.ok(md.includes("## Lifestyle"));
});

test("lista os 25 produtos ativos", () => {
  const md = generateCatalogMarkdown("2026-12-24");
  const bullets = md.split("\n").filter((l) => l.startsWith("- **"));
  assert.equal(bullets.length, 25);
  assert.ok(md.includes("Prensa Francesa de Vidro"));
  assert.ok(md.includes("Moedor Manual de Cerâmica"));
  assert.ok(md.includes("Caneca Capivara Barista"));
});

test("não reproduz preço nem estoque", () => {
  const md = generateCatalogMarkdown("2026-12-24");
  assert.ok(!/R\$/.test(md));
  assert.ok(!/149\.90/.test(md));
  assert.ok(!/999999/.test(md));
});

test("tem front matter com título e revisão", () => {
  const md = generateCatalogMarkdown("2026-12-24");
  assert.ok(md.startsWith("---\n"));
  assert.ok(md.includes("title: Catálogo e categorias"));
  assert.ok(md.includes("revisao: 2026-12-24"));
});

test("catálogo gerado não contém PII", () => {
  assert.deepEqual(checkText(generateCatalogMarkdown("2026-12-24")), []);
});
