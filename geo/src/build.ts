/**
 * Gerador GEO (idempotente): lê o catálogo + enriquecimento e escreve todos os
 * artefatos em `frontend/` (deploy do CDK). Rodar duas vezes com os mesmos dados
 * produz exatamente os mesmos arquivos.
 *
 *   npm run geo:build
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { CATEGORIES, FRONTEND_DIR, type CategoryDef } from "./config.js";
import { groupByCategory, loadGeoProducts } from "./data.js";
import {
  renderCatalogJson,
  renderCategoryPage,
  renderHomeBlock,
  renderLlms,
  renderProductPage,
  renderRobots,
  renderSitemap,
} from "./render.js";
import type { GeoProduct } from "./types.js";

const GEO_START = "<!-- geo:start";
const GEO_END = "<!-- geo:end -->";

function write(relPath: string, content: string): string {
  const abs = join(FRONTEND_DIR, relPath);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, content, "utf8");
  return abs;
}

/** Insere/substitui o bloco GEO (Organization/WebSite + alternate) no `<head>`. */
export function applyHomeBlock(src: string, block: string): string {
  const start = src.indexOf(GEO_START);
  const end = src.indexOf(GEO_END);
  if (start !== -1 && end !== -1) {
    return src.slice(0, start) + block + src.slice(end + GEO_END.length);
  }
  const headClose = src.indexOf("</head>");
  if (headClose === -1) throw new Error("index.html sem </head>");
  return src.slice(0, headClose) + block + "\n" + src.slice(headClose);
}

export function patchIndexHtml(block: string): string {
  const path = join(FRONTEND_DIR, "index.html");
  const src = readFileSync(path, "utf8");
  const next = applyHomeBlock(src, block);
  writeFileSync(path, next, "utf8");
  return path;
}

export function build(): { files: string[]; products: GeoProduct[] } {
  const products = loadGeoProducts();
  const byCategory = groupByCategory(products);
  const files: string[] = [];

  for (const p of products) {
    files.push(write(`produto/${p.slug}.html`, renderProductPage(p)));
  }
  for (const c of CATEGORIES) {
    const list = byCategory.get(c.slug) ?? [];
    files.push(write(`categoria/${c.slug}.html`, renderCategoryPage(c, list)));
  }

  const homeLastmod =
    [...products.map((p) => p.lastmod).filter(Boolean)].sort().at(-1) ?? "";

  files.push(write("sitemap.xml", renderSitemap(products, CATEGORIES, homeLastmod)));
  files.push(write("robots.txt", renderRobots()));
  files.push(write("llms.txt", renderLlms(products, CATEGORIES)));
  files.push(write("catalog.json", renderCatalogJson(products)));
  files.push(patchIndexHtml(renderHomeBlock()));

  return { files, products };
}

export function categories(): CategoryDef[] {
  return CATEGORIES;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { files, products } = build();
  console.log(`[geo:build] ${products.length} produtos ativos · ${CATEGORIES.length} categorias`);
  for (const f of files) console.log(`  + ${f.replace(FRONTEND_DIR + "/", "")}`);
}
