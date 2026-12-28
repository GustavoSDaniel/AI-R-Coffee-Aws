import { test } from "node:test";
import assert from "node:assert/strict";
import { CATEGORIES } from "../src/config.js";
import { groupByCategory, loadGeoProducts } from "../src/data.js";
import { renderCategoryPage, renderProductPage } from "../src/render.js";
import { flatten, jsonLdDocs, nodesOf } from "../src/validate.js";

test("parse do JSON-LD: Product/Offer/BreadcrumbList/FAQPage", () => {
  const p = loadGeoProducts()[0];
  const html = renderProductPage(p);
  const docs = jsonLdDocs(html);
  assert.equal(docs.length, 1);

  const types = flatten(docs[0]).map((n) => n["@type"]);
  for (const t of ["Product", "Offer", "BreadcrumbList", "FAQPage"]) {
    assert.ok(types.includes(t), `esperava ${t}`);
  }

  const offer = nodesOf(html, "Offer")[0];
  assert.equal(String(offer.price), p.price);
  assert.equal(offer.availability, "https://schema.org/InStock");
});

test("todo additionalProperty existe na fonte (ficha técnica)", () => {
  const p = loadGeoProducts().find((x) => x.name === "Prensa Francesa de Vidro")!;
  const prod = nodesOf(renderProductPage(p), "Product")[0];
  const ap = prod.additionalProperty as Array<{ name: string; value: string }>;
  const byName = new Map(ap.map((x) => [x.name, x.value]));
  assert.equal(byName.get("Categoria"), "Acessórios");
  assert.equal(byName.get("Unidade de medida"), "Unidade");
  assert.equal(byName.get("Material"), "vidro borossilicato");
  assert.equal(byName.get("Capacidade"), "600ml");
});

test("FAQPage usa somente as perguntas aprovadas", () => {
  const p = loadGeoProducts()[0];
  const faq = nodesOf(renderProductPage(p), "FAQPage")[0];
  const qs = faq.mainEntity as Array<{ name: string }>;
  assert.equal(qs.length, p.faq.length);
  assert.deepEqual(
    qs.map((q) => q.name).sort(),
    p.faq.map((f) => f.pergunta).sort()
  );
});

test("categoria: ItemList com todos os produtos da categoria", () => {
  const products = loadGeoProducts();
  const by = groupByCategory(products);
  const cafe = by.get("cafe")!;
  const html = renderCategoryPage(CATEGORIES[0], cafe);
  const list = nodesOf(html, "ItemList")[0];
  assert.equal(list.numberOfItems, cafe.length);
  const items = list.itemListElement as Array<{ name: string; url: string }>;
  assert.equal(items.length, cafe.length);
  assert.equal(items[0].name, cafe[0].name);
  assert.ok(items[0].url.endsWith(`/produto/${cafe[0].slug}.html`));
});
