import { test } from "node:test";
import assert from "node:assert/strict";
import { applyHomeBlock } from "../src/build.js";
import { CATEGORIES } from "../src/config.js";
import { loadGeoProducts } from "../src/data.js";
import {
  fichaRows,
  formatBRL,
  renderCatalogJson,
  renderProductPage,
  renderSitemap,
} from "../src/render.js";
import { nodesOf } from "../src/validate.js";
import type { GeoProduct } from "../src/types.js";

function makeProduct(overrides: Partial<GeoProduct> = {}): GeoProduct {
  return {
    id: "00000000-0000-4000-8000-000000000000",
    categoryId: "0cc5fb9e-93a6-4251-ac87-0ba755d729d2",
    categoryName: "Café",
    categorySlug: "cafe",
    name: "Cappuccino de Avelã",
    description: "Equilíbrio perfeito entre café, leite vaporizado e xarope de avelã.",
    price: "16.50",
    quantity: 999999,
    unitMeasure: "UN",
    imageUrl: "assets/img/img1.jpg",
    slug: "cappuccino-de-avela",
    resumoCurto: "Cappuccino de Avelã: equilíbrio perfeito.",
    descricaoGeo: "Parágrafo um.\n\nParágrafo dois.",
    faq: [{ pergunta: "Qual o preço?", resposta: "R$ 16,50" }],
    atributos: {
      categoria: "Café",
      unidadeMedida: "UN",
      preco: "16.50",
      material: null,
      capacidade: null,
    },
    lastmod: "2026-12-24",
    available: true,
    ...overrides,
  };
}

test("loadGeoProducts lê 25 produtos ativos, slugs únicos e preço 2 casas", () => {
  const products = loadGeoProducts();
  assert.equal(products.length, 25);
  assert.equal(new Set(products.map((p) => p.slug)).size, 25);
  for (const p of products) {
    assert.match(p.price, /^\d+\.\d{2}$/, `preço 2 casas: ${p.name}`);
    assert.equal(p.available, p.quantity > 0);
    assert.equal(p.faq.length, 3, `FAQ aprovada: ${p.name}`);
  }
});

test("página de produto: h1, preço, disponibilidade, ficha, FAQ e canonical", () => {
  const html = renderProductPage(makeProduct());
  assert.ok(html.includes("<h1>Cappuccino de Avelã</h1>"));
  assert.ok(html.includes(formatBRL("16.50")));
  assert.ok(html.includes("Em estoque"));
  assert.ok(html.includes("Ficha técnica"));
  assert.ok(html.includes("<th>Categoria</th><td>Café</td>"));
  assert.ok(html.includes("Perguntas frequentes"));
  assert.ok(html.includes("<dt>Qual o preço?</dt><dd>R$ 16,50</dd>"));
  assert.ok(
    html.includes(
      'rel="canonical" href="https://d2mk8vsha3k8r9.cloudfront.net/produto/cappuccino-de-avela.html"'
    )
  );
});

test("página de produto: JSON-LD com preço/disponibilidade coerentes", () => {
  const html = renderProductPage(makeProduct());
  const offer = nodesOf(html, "Offer")[0];
  assert.equal(String(offer.price), "16.50");
  assert.equal(offer.priceCurrency, "BRL");
  assert.equal(offer.availability, "https://schema.org/InStock");

  const graph = nodesOf(html, "Product")[0];
  assert.equal(graph.name, "Cappuccino de Avelã");
  assert.equal(
    graph.description,
    "Equilíbrio perfeito entre café, leite vaporizado e xarope de avelã."
  );
});

test("produto sem estoque vira OutOfStock e 'Fora de estoque'", () => {
  const html = renderProductPage(makeProduct({ quantity: 0, available: false }));
  assert.ok(html.includes("Fora de estoque"));
  const offer = nodesOf(html, "Offer")[0];
  assert.equal(offer.availability, "https://schema.org/OutOfStock");
});

test("ficha técnica só inclui atributos com fonte", () => {
  assert.deepEqual(fichaRows(makeProduct()), [
    ["Categoria", "Café"],
    ["Unidade de medida", "Unidade"],
  ]);
  assert.deepEqual(
    fichaRows(
      makeProduct({
        atributos: {
          categoria: "Café",
          unidadeMedida: "UN",
          preco: "16.50",
          material: "inox",
          capacidade: "350ml",
        },
      })
    ),
    [
      ["Categoria", "Café"],
      ["Unidade de medida", "Unidade"],
      ["Material", "inox"],
      ["Capacidade", "350ml"],
    ]
  );
});

test("catalog.json lista todos os produtos com campos coerentes", () => {
  const products = loadGeoProducts();
  const data = JSON.parse(renderCatalogJson(products)) as {
    currency: string;
    products: Array<Record<string, unknown>>;
  };
  assert.equal(data.currency, "BRL");
  assert.equal(data.products.length, 25);
  const first = data.products[0];
  assert.ok(first.id && first.name && first.description && first.price);
  assert.ok(first.url && first.image);
  assert.equal(first.currency, "BRL");
  assert.equal(first.availability, "InStock");
});

test("sitemap tem home + 3 categorias + 25 produtos, com lastmod", () => {
  const products = loadGeoProducts();
  const xml = renderSitemap(products, CATEGORIES, "2026-12-24");
  const locs = (xml.match(/<loc>/g) ?? []).length;
  assert.equal(locs, 1 + 3 + 25);
  assert.ok(xml.includes("<lastmod>2026-12-24</lastmod>"));
});

test("applyHomeBlock é idempotente (bloco GEO único)", () => {
  const src = "<html><head><title>x</title></head><body></body></html>";
  const block = "<!-- geo:start -->X<!-- geo:end -->";
  const once = applyHomeBlock(src, block);
  const twice = applyHomeBlock(once, block);
  assert.equal(twice, once);
  assert.equal((once.match(/geo:start/g) ?? []).length, 1);
  assert.ok(once.includes("<!-- geo:start -->"));
});
