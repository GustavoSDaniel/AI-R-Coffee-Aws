/**
 * Validador GEO (`npm run geo:validate`).
 *
 * Confere os artefatos gerados contra a fonte (catálogo + enriquecimento):
 *  - parse de todo JSON-LD e campos obrigatórios por @type;
 *  - preço/disponibilidade coerentes com o catálogo;
 *  - todo atributo do JSON-LD existe na fonte (additionalProperty/FAQ/etc.);
 *  - links internos apontam para arquivos existentes;
 *  - localmente: imagens existem em `frontend/`; conteúdo de llms.txt/catalog.json.
 *
 * Com `--remote`, além disso faz HEAD nas URLs publicadas (imagens) e confere os
 * content-types servidos (llms.txt → text/plain, catalog.json → application/json).
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BASE_URL,
  CATEGORIES,
  FRONTEND_DIR,
  STORE_NAME,
  type CategoryDef,
} from "./config.js";
import { groupByCategory, loadGeoProducts } from "./data.js";
import {
  SCHEMA_IN_STOCK,
  SCHEMA_OUT_OF_STOCK,
  absoluteUrl,
  categoryUrl,
  fichaRows,
  productUrl,
} from "./render.js";
import type { GeoProduct } from "./types.js";

const REMOTE = process.argv.includes("--remote");

interface Finding {
  level: "error" | "warn" | "ok";
  check: string;
  detail: string;
}

type Node = Record<string, unknown>;

function jsonLdDocs(html: string): unknown[] {
  const out: unknown[] = [];
  const re = /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    out.push(JSON.parse(m[1].trim()));
  }
  return out;
}

export { jsonLdDocs };

function flatten(doc: unknown): Node[] {
  if (Array.isArray(doc)) return doc.flatMap(flatten);
  if (doc && typeof doc === "object") {
    const o = doc as Node;
    if (Array.isArray(o["@graph"])) return (o["@graph"] as unknown[]).flatMap(flatten);
    return [o];
  }
  return [];
}

export { flatten };

function nodesOf(html: string, type: string): Node[] {
  return jsonLdDocs(html).flatMap(flatten).filter((n) => n["@type"] === type);
}

export { nodesOf };

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

class Collector {
  findings: Finding[] = [];
  constructor(private scope: string) {}

  error(check: string, detail: string) {
    this.findings.push({ level: "error", check: `${this.scope}: ${check}`, detail });
  }
  warn(check: string, detail: string) {
    this.findings.push({ level: "warn", check: `${this.scope}: ${check}`, detail });
  }
  ok(check: string, detail: string) {
    this.findings.push({ level: "ok", check: `${this.scope}: ${check}`, detail });
  }
  expect(cond: boolean, check: string, detail: string) {
    if (cond) this.ok(check, detail);
    else this.error(check, detail);
  }
}

function readIfExists(rel: string): string | undefined {
  const abs = join(FRONTEND_DIR, rel);
  return existsSync(abs) ? readFileSync(abs, "utf8") : undefined;
}

function validateProduct(c: Collector, p: GeoProduct): void {
  const rel = `produto/${p.slug}.html`;
  const html = readIfExists(rel);
  c.expect(!!html, "arquivo existe", rel);
  if (!html) return;

  const products = nodesOf(html, "Product");
  c.expect(products.length === 1, "JSON-LD Product", `${rel}: ${products.length} node(s)`);
  const prod = products[0];
  if (prod) {
    c.expect(str(prod.name) === p.name, "Product.name = catálogo", str(prod.name));
    c.expect(
      str(prod.description) === p.description,
      "Product.description = catálogo",
      str(prod.description)
    );
    c.expect(str(prod.image) === absoluteUrl(p.imageUrl), "Product.image = catálogo", str(prod.image));
    c.expect(str(prod.url) === productUrl(p), "Product.url = canônico", str(prod.url));

    const ap = prod.additionalProperty as Array<Record<string, unknown>> | undefined;
    const expected = fichaRows(p);
    c.expect(Array.isArray(ap) && ap.length === expected.length, "additionalProperty (contagem)", `${rel}`);
    if (Array.isArray(ap)) {
      for (const [name, value] of expected) {
        const found = ap.some((x) => str(x.name) === name && str(x.value) === value);
        c.expect(found, `additionalProperty tem fonte (${name})`, `${name} = ${value}`);
      }
      for (const x of ap) {
        const name = str(x.name);
        const known = expected.some(([n]) => n === name);
        c.expect(known, `additionalProperty não inventa campo (${name})`, name);
      }
    }

    const offerId = prod.offers && (prod.offers as Node)["@id"];
    const offers = nodesOf(html, "Offer");
    const offer = offers.find((o) => (o["@id"] === offerId)) ?? offers[0];
    c.expect(!!offer, "Offer presente", rel);
    if (offer) {
      c.expect(String(offer.price) === p.price, "Offer.price = catálogo", `${String(offer.price)} vs ${p.price}`);
      c.expect(str(offer.priceCurrency) === "BRL", "Offer.priceCurrency = BRL", str(offer.priceCurrency));
      const want = p.available ? SCHEMA_IN_STOCK : SCHEMA_OUT_OF_STOCK;
      c.expect(str(offer.availability) === want, "Offer.availability coerente com estoque", str(offer.availability));
      c.expect(str(offer.url) === productUrl(p), "Offer.url = canônico", str(offer.url));
    }
  }

  const bc = nodesOf(html, "BreadcrumbList")[0];
  c.expect(!!bc, "BreadcrumbList presente", rel);
  if (bc) {
    const items = (bc.itemListElement as Node[]) ?? [];
    const names = items.map((it) => str(it.name));
    c.expect(
      names.join(" > ") === `Loja > ${p.categoryName} > ${p.name}`,
      "BreadcrumbList coerente",
      names.join(" > ")
    );
  }

  if (p.faq.length > 0) {
    const faq = nodesOf(html, "FAQPage")[0];
    c.expect(!!faq, "FAQPage presente", rel);
    if (faq) {
      const qs = (faq.mainEntity as Node[]) ?? [];
      c.expect(qs.length === p.faq.length, "FAQPage tem as perguntas aprovadas", `${qs.length}/${p.faq.length}`);
      for (const f of p.faq) {
        const found = qs.some(
          (q) => str(q.name) === f.pergunta && str((q.acceptedAnswer as Node)?.text) === f.resposta
        );
        c.expect(found, `FAQ tem fonte (${f.pergunta})`, f.resposta);
      }
    }
  }

  c.expect(html.includes(`<h1>${p.name}</h1>`), "h1 = nome do produto", p.name);
  c.expect(html.includes(`<link rel="canonical" href="${productUrl(p)}"`), "canonical = URL esperada", productUrl(p));
  c.expect(html.includes(`/#/produto/${p.id}`), "botão comprar aponta para o produto", p.id);

  const localImg = join(FRONTEND_DIR, p.imageUrl);
  c.expect(existsSync(localImg), "imagem existe localmente", p.imageUrl);
}

function validateCategory(c: Collector, cat: CategoryDef, products: GeoProduct[]): void {
  const rel = `categoria/${cat.slug}.html`;
  const html = readIfExists(rel);
  c.expect(!!html, "arquivo existe", rel);
  if (!html) return;

  const lists = nodesOf(html, "ItemList");
  c.expect(lists.length === 1, "JSON-LD ItemList", `${rel}: ${lists.length} node(s)`);
  const list = lists[0];
  if (list) {
    c.expect(list.numberOfItems === products.length, "ItemList.numberOfItems", `${list.numberOfItems} vs ${products.length}`);
    const items = (list.itemListElement as Node[]) ?? [];
    c.expect(items.length === products.length, "ItemList.itemListElement", `${items.length}`);
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const p = products[i];
      c.expect(str(it.name) === p.name && str(it.url) === productUrl(p), `ItemList posição ${i + 1} = ${p.name}`, str(it.url));
    }
  }

  const bc = nodesOf(html, "BreadcrumbList")[0];
  c.expect(!!bc, "BreadcrumbList presente", rel);
  if (bc) {
    const items = (bc.itemListElement as Node[]) ?? [];
    const names = items.map((it) => str(it.name));
    c.expect(names.join(" > ") === `Loja > ${cat.name}`, "BreadcrumbList coerente", names.join(" > "));
  }

  c.expect(html.includes(`<h1>${cat.name}</h1>`), "h1 = nome da categoria", cat.name);
  for (const p of products) {
    const target = readIfExists(`produto/${p.slug}.html`);
    c.expect(!!target, `link de produto existe (${p.name})`, `produto/${p.slug}.html`);
  }
}

function validateHome(c: Collector): void {
  const html = readIfExists("index.html");
  c.expect(!!html, "index.html existe", "index.html");
  if (!html) return;

  c.expect(nodesOf(html, "Organization").length >= 1, "JSON-LD Organization", "index.html");
  c.expect(nodesOf(html, "WebSite").length >= 1, "JSON-LD WebSite", "index.html");
  c.expect(
    html.includes('rel="alternate" type="application/json"') && html.includes("catalog.json"),
    "link alternate → catalog.json",
    "index.html"
  );
}

function validateSitemap(c: Collector, products: GeoProduct[]): void {
  const xml = readIfExists("sitemap.xml");
  c.expect(!!xml, "sitemap.xml existe", "sitemap.xml");
  if (!xml) return;

  c.expect(xml.includes(`<loc>${BASE_URL}/</loc>`), "sitemap tem a home", `${BASE_URL}/`);
  for (const cat of CATEGORIES) {
    c.expect(xml.includes(`<loc>${categoryUrl(cat.slug)}</loc>`), `sitemap tem categoria ${cat.name}`, categoryUrl(cat.slug));
  }
  for (const p of products) {
    c.expect(xml.includes(`<loc>${productUrl(p)}</loc>`), `sitemap tem produto ${p.name}`, productUrl(p));
  }
  c.expect(/<lastmod>/.test(xml), "sitemap tem lastmod", "sitemap.xml");
}

function validateRobots(c: Collector): void {
  const txt = readIfExists("robots.txt");
  c.expect(!!txt, "robots.txt existe", "robots.txt");
  if (!txt) return;
  c.expect(txt.includes("Disallow: /checkout/"), "robots.txt mantém Disallow /checkout/", "robots.txt");
  c.expect(txt.includes(`Sitemap: ${BASE_URL}/sitemap.xml`), "robots.txt aponta o Sitemap", "robots.txt");
}

function validateLlms(c: Collector, products: GeoProduct[]): void {
  const txt = readIfExists("llms.txt");
  c.expect(!!txt, "llms.txt existe", "llms.txt");
  if (!txt) return;
  c.expect(txt.startsWith(`# ${STORE_NAME}`), "llms.txt tem o resumo da loja", "llms.txt");
  for (const cat of CATEGORIES) {
    c.expect(txt.includes(categoryUrl(cat.slug)), `llms.txt liga categoria ${cat.name}`, categoryUrl(cat.slug));
  }
  for (const p of products) {
    c.expect(txt.includes(productUrl(p)), `llms.txt liga produto ${p.name}`, productUrl(p));
  }
  c.expect(txt.includes(`${BASE_URL}/catalog.json`), "llms.txt liga o catálogo", `${BASE_URL}/catalog.json`);
}

function validateCatalogJson(c: Collector, products: GeoProduct[]): void {
  const raw = readIfExists("catalog.json");
  c.expect(!!raw, "catalog.json existe", "catalog.json");
  if (!raw) return;

  let data: { currency?: string; products?: Array<Record<string, unknown>> };
  try {
    data = JSON.parse(raw) as { currency?: string; products?: Array<Record<string, unknown>> };
  } catch (e) {
    c.error("catalog.json é JSON válido", String(e));
    return;
  }
  c.expect(data.currency === "BRL", "catalog.json moeda BRL", String(data.currency));
  c.expect(Array.isArray(data.products) && data.products.length === products.length, "catalog.json tem todos os produtos", `${data.products?.length}/${products.length}`);
  if (Array.isArray(data.products)) {
    for (const p of products) {
      const row = data.products.find((r) => r.id === p.id);
      c.expect(!!row, `catalog.json contém ${p.name}`, p.id);
      if (row) {
        c.expect(row.name === p.name, `catalog.json name (${p.name})`, str(row.name));
        c.expect(row.price === p.price, `catalog.json price (${p.name})`, `${str(row.price)} vs ${p.price}`);
        c.expect(row.availability === (p.available ? "InStock" : "OutOfStock"), `catalog.json availability (${p.name})`, str(row.availability));
        c.expect(row.url === productUrl(p), `catalog.json url (${p.name})`, str(row.url));
      }
    }
  }
}

async function validateRemote(c: Collector, products: GeoProduct[]): Promise<void> {
  const heads: Array<[string, string]> = [
    ...products.map((p) => [absoluteUrl(p.imageUrl), "imagem"] as [string, string]),
    [`${BASE_URL}/llms.txt`, "llms.txt"],
    [`${BASE_URL}/catalog.json`, "catalog.json"],
  ];
  for (const [url, label] of heads) {
    try {
      const res = await fetch(url, { method: "HEAD" });
      const ct = res.headers.get("content-type") ?? "";
      c.expect(res.ok, `HEAD ${label}`, `${url} → ${res.status}`);
      if (label === "llms.txt") {
        c.expect(ct.includes("text/plain"), "llms.txt content-type = text/plain", ct);
      } else if (label === "catalog.json") {
        c.expect(ct.includes("application/json"), "catalog.json content-type = application/json", ct);
      }
    } catch (e) {
      c.error(`HEAD ${label}`, String(e));
    }
  }
}

function renderReport(result: { findings: Finding[] }, products: GeoProduct[]): string {
  const errors = result.findings.filter((f) => f.level === "error");
  const warns = result.findings.filter((f) => f.level === "warn");
  const oks = result.findings.filter((f) => f.level === "ok");

  const lines: string[] = [];
  lines.push("# Validação GEO (geo:validate)");
  lines.push("");
  lines.push(`> ${products.length} produtos ativos · ${CATEGORIES.length} categorias · base \`${BASE_URL}\` · modo ${REMOTE ? "remoto" : "local"}.`);
  lines.push(`> **${errors.length} erro(s) · ${warns.length} aviso(s) · ${oks.length} checagens OK.**`);
  lines.push("");

  if (errors.length) {
    lines.push("## Erros");
    lines.push("");
    for (const f of errors) lines.push(`- ❌ **${f.check}** — ${f.detail}`);
    lines.push("");
  }
  if (warns.length) {
    lines.push("## Avisos");
    lines.push("");
    for (const f of warns) lines.push(`- ⚠️ ${f.check} — ${f.detail}`);
    lines.push("");
  }

  lines.push("## Validação manual (validator.schema.org)");
  lines.push("");
  lines.push("Cole a URL de cada página abaixo no https://validator.schema.org/ e confira os resultados:");
  lines.push("");
  const first = products[0];
  const firstCat = CATEGORIES[0];
  lines.push(`1. **Produto** — ${first ? productUrl(first) : "—"}`);
  lines.push(`2. **Categoria** — ${firstCat ? categoryUrl(firstCat.slug) : "—"}`);
  lines.push(`3. **Home** — ${BASE_URL}/`);
  lines.push("");

  return lines.join("\n") + "\n";
}

async function main(): Promise<void> {
  const products = loadGeoProducts();
  const byCategory = groupByCategory(products);

  const collectors: Collector[] = [];
  const productScope = new Collector("produto");
  for (const p of products) validateProduct(productScope, p);
  collectors.push(productScope);

  const catScope = new Collector("categoria");
  for (const c of CATEGORIES) validateCategory(catScope, c, byCategory.get(c.slug) ?? []);
  collectors.push(catScope);

  const homeScope = new Collector("home");
  validateHome(homeScope);
  collectors.push(homeScope);

  const miscScope = new Collector("site");
  validateSitemap(miscScope, products);
  validateRobots(miscScope);
  validateLlms(miscScope, products);
  validateCatalogJson(miscScope, products);
  collectors.push(miscScope);

  if (REMOTE) {
    const remoteScope = new Collector("remote");
    await validateRemote(remoteScope, products);
    collectors.push(remoteScope);
  }

  const findings = collectors.flatMap((c) => c.findings);
  const errors = findings.filter((f) => f.level === "error");
  const warns = findings.filter((f) => f.level === "warn");

  for (const f of findings.filter((x) => x.level === "error")) {
    console.error(`✗ ${f.check} — ${f.detail}`);
  }
  for (const f of findings.filter((x) => x.level === "warn")) {
    console.warn(`⚠ ${f.check} — ${f.detail}`);
  }
  console.log(
    `[geo:validate] ${errors.length} erro(s) · ${warns.length} aviso(s) · ${findings.filter((f) => f.level === "ok").length} OK`
  );

  const report = renderReport({ findings }, products);
  writeReport(report);

  if (errors.length) process.exitCode = 1;
}

const HERE = dirname(fileURLToPath(import.meta.url));
const REPORT_FILE = resolve(HERE, "../../docs/desafio2/geo-validacao.md");

function writeReport(report: string): void {
  mkdirSync(dirname(REPORT_FILE), { recursive: true });
  writeFileSync(REPORT_FILE, report, "utf8");
  console.log(`[geo:validate] relatório: ${REPORT_FILE}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
