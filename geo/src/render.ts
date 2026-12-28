/**
 * Renderização dos artefatos GEO. Toda string vinda do catálogo/enriquecimento
 * passa por `escapeHtml` (HTML) ou `jsonLdScript` (JSON-LD) — nunca é interpolada
 * crua. Os atributos da ficha técnica viram `additionalProperty` no JSON-LD e
 * linhas `<tr>` na tabela do HTML, sempre com fonte (categoria, unidade,
 * material/capacidade quando a ficha os cita).
 */
import {
  BASE_URL,
  STORE_DESCRIPTION,
  STORE_NAME,
  type CategoryDef,
} from "./config.js";
import { escapeHtml, jsonLdScript } from "./escape.js";
import type { GeoProduct } from "./types.js";

const BRL = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

const UNIT_LABELS: Record<string, string> = { UN: "Unidade", KIT: "Kit" };

export function formatBRL(price: string): string {
  const n = Number(price);
  return BRL.format(Number.isFinite(n) ? n : 0);
}

export function unitLabel(unitMeasure: string): string {
  return UNIT_LABELS[unitMeasure] ?? unitMeasure;
}

export function absoluteUrl(relative: string): string {
  const path = relative.startsWith("/") ? relative : `/${relative}`;
  return `${BASE_URL}${path}`;
}

export function productUrl(p: GeoProduct): string {
  return `${BASE_URL}/produto/${p.slug}.html`;
}

export function categoryUrl(slug: string): string {
  return `${BASE_URL}/categoria/${slug}.html`;
}

export const SCHEMA_IN_STOCK = "https://schema.org/InStock";
export const SCHEMA_OUT_OF_STOCK = "https://schema.org/OutOfStock";

/** Atributos da ficha técnica (linhas da tabela e `additionalProperty`). */
export function fichaRows(p: GeoProduct): Array<[string, string]> {
  const rows: Array<[string, string]> = [
    ["Categoria", p.categoryName],
    ["Unidade de medida", unitLabel(p.unitMeasure)],
  ];
  const material = p.atributos.material;
  const capacidade = p.atributos.capacidade;
  if (material) rows.push(["Material", material]);
  if (capacidade) rows.push(["Capacidade", capacidade]);
  return rows;
}

function additionalProperty(p: GeoProduct): unknown[] {
  return fichaRows(p).map(([name, value]) => ({
    "@type": "PropertyValue",
    name,
    value,
  }));
}

function productGraph(p: GeoProduct): unknown {
  const url = productUrl(p);
  const image = absoluteUrl(p.imageUrl);
  const availability = p.available ? SCHEMA_IN_STOCK : SCHEMA_OUT_OF_STOCK;

  const graph: unknown[] = [
    {
      "@type": "Product",
      "@id": `${url}#produto`,
      name: p.name,
      description: p.description,
      image,
      url,
      additionalProperty: additionalProperty(p),
      offers: { "@id": `${url}#oferta` },
    },
    {
      "@type": "Offer",
      "@id": `${url}#oferta`,
      price: p.price,
      priceCurrency: "BRL",
      availability,
      url,
    },
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Loja", item: `${BASE_URL}/` },
        {
          "@type": "ListItem",
          position: 2,
          name: p.categoryName,
          item: categoryUrl(p.categorySlug),
        },
        { "@type": "ListItem", position: 3, name: p.name, item: url },
      ],
    },
  ];

  if (p.faq.length > 0) {
    graph.push({
      "@type": "FAQPage",
      mainEntity: p.faq.map((q) => ({
        "@type": "Question",
        name: q.pergunta,
        acceptedAnswer: { "@type": "Answer", text: q.resposta },
      })),
    });
  }

  return { "@context": "https://schema.org/", "@graph": graph };
}

function categoryGraph(
  category: CategoryDef,
  products: GeoProduct[]
): unknown {
  const url = categoryUrl(category.slug);
  return {
    "@context": "https://schema.org/",
    "@graph": [
      {
        "@type": "ItemList",
        name: `${category.name} — ${STORE_NAME}`,
        numberOfItems: products.length,
        itemListElement: products.map((p, i) => ({
          "@type": "ListItem",
          position: i + 1,
          name: p.name,
          url: productUrl(p),
        })),
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Loja", item: `${BASE_URL}/` },
          { "@type": "ListItem", position: 2, name: category.name, item: url },
        ],
      },
    ],
  };
}

const CSS = `
:root{--bg:#120d0a;--panel:#1d1612;--gold:#e3c98a;--text:#f1e6d4;--muted:#b8a68f;--line:#2e241d}
*{box-sizing:border-box}
body{margin:0;font-family:Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:var(--bg);color:var(--text);line-height:1.6}
a{color:var(--gold)}
.container{max-width:960px;margin:0 auto;padding:32px 20px 64px}
.brand{display:inline-flex;align-items:center;gap:10px;text-decoration:none;color:var(--text);font-weight:700;font-size:20px}
.brand small{display:block;font-weight:400;color:var(--muted);font-size:12px}
.crumbs{margin:20px 0;font-size:14px;color:var(--muted)}
.crumbs a{color:var(--gold);text-decoration:none}
h1{font-family:Fraunces,Georgia,serif;font-size:40px;line-height:1.15;margin:0 0 8px}
h2{font-family:Fraunces,Georgia,serif;font-size:22px;margin:0 0 14px;color:var(--gold)}
.card{display:grid;grid-template-columns:minmax(280px,440px) 1fr;gap:36px;align-items:start}
@media(max-width:720px){.card{grid-template-columns:1fr}}
.card img{width:100%;border-radius:16px;border:1px solid var(--line);display:block}
.price{font-size:30px;font-weight:700;color:var(--gold);margin:0 0 6px}
.availability{font-size:14px;margin:0 0 18px}
.availability.is-in{color:#8fd18f}
.availability.is-out{color:#e08a8a}
.desc{color:var(--muted);font-size:17px;margin:0 0 24px}
.buy{display:inline-block;background:var(--gold);color:#2a1a12;font-weight:600;padding:12px 22px;border-radius:10px;text-decoration:none}
.block{margin-top:40px}
.block p{color:var(--muted);font-size:16px;margin:0 0 12px}
.fine-table{width:100%;border-collapse:collapse;font-size:15px}
.fine-table th,.fine-table td{padding:10px 12px;border-bottom:1px solid var(--line);text-align:left}
.fine-table th{color:var(--muted);font-weight:500;width:40%}
.faq{margin:0}
.faq dt{font-weight:600;color:var(--gold);margin-top:18px}
.faq dd{margin:4px 0 0;color:var(--muted)}
.list{list-style:none;padding:0;margin:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:18px}
.list a{display:block;background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:14px;text-decoration:none;color:var(--text)}
.list a:hover{border-color:var(--gold)}
.list .p-name{font-weight:600}
.list .p-price{color:var(--gold);font-weight:700;margin-top:6px}
.fine{margin-top:40px;color:var(--muted);font-size:13px}
`;

function productBody(p: GeoProduct): string {
  const url = productUrl(p);
  const image = absoluteUrl(p.imageUrl);
  const availability = p.available ? "Em estoque" : "Fora de estoque";
  const availClass = p.available ? "is-in" : "is-out";
  const rows = fichaRows(p);
  const faqHtml = p.faq
    .map(
      (q) =>
        `<dt>${escapeHtml(q.pergunta)}</dt><dd>${escapeHtml(q.resposta)}</dd>`
    )
    .join("\n      ");
  const geoParagraphs = p.descricaoGeo
    .split(/\n+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => `<p>${escapeHtml(s)}</p>`)
    .join("\n      ");

  // Evita duplicar a descrição quando a enriquecida é idêntica à factual.
  const descricaoSection =
    p.descricaoGeo && p.descricaoGeo !== p.description
      ? `\n    <section class="block">\n      <h2>Descrição</h2>\n      ${geoParagraphs}\n    </section>`
      : "";

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(p.name)} — ${STORE_NAME}</title>
  <meta name="description" content="${escapeHtml(p.resumoCurto)}" />
  <link rel="canonical" href="${url}" />
  <link rel="icon" href="/assets/favicon.svg" type="image/svg+xml" />
  <meta property="og:type" content="product" />
  <meta property="og:site_name" content="${STORE_NAME}" />
  <meta property="og:title" content="${escapeHtml(p.name)} — ${STORE_NAME}" />
  <meta property="og:description" content="${escapeHtml(p.resumoCurto)}" />
  <meta property="og:url" content="${url}" />
  <meta property="og:image" content="${image}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeHtml(p.name)} — ${STORE_NAME}" />
  <meta name="twitter:description" content="${escapeHtml(p.resumoCurto)}" />
  <meta name="twitter:image" content="${image}" />
  ${jsonLdScript(productGraph(p))}
  <style>${CSS}</style>
</head>
<body>
  <div class="container">
    <a class="brand" href="/"><span>${STORE_NAME}</span><small>${escapeHtml(
      STORE_DESCRIPTION
    )}</small></a>
    <nav class="crumbs" aria-label="breadcrumb"><a href="/">Loja</a> &nbsp;/&nbsp; <a href="${categoryUrl(
      p.categorySlug
    )}">${escapeHtml(p.categoryName)}</a> &nbsp;/&nbsp; <span>${escapeHtml(
      p.name
    )}</span></nav>
    <article class="card">
      <img src="${image}" alt="${escapeHtml(p.name)}" />
      <div>
        <h1>${escapeHtml(p.name)}</h1>
        <p class="price">${formatBRL(p.price)}</p>
        <p class="availability ${availClass}">${availability}</p>
        <p class="desc">${escapeHtml(p.description)}</p>
        <a class="buy" href="${BASE_URL}/#/produto/${p.id}">Comprar na loja</a>
      </div>
    </article>${descricaoSection}
    <section class="block">
      <h2>Ficha técnica</h2>
      <table class="fine-table">
        <tbody>
${rows
  .map(
    ([k, v]) =>
      `          <tr><th>${escapeHtml(k)}</th><td>${escapeHtml(v)}</td></tr>`
  )
  .join("\n")}
        </tbody>
      </table>
    </section>
    <section class="block">
      <h2>Perguntas frequentes</h2>
      <dl class="faq">
      ${faqHtml}
      </dl>
    </section>
    <p class="fine">Produto do catálogo ${STORE_NAME}. Preço e descrição refletem o catálogo oficial da loja.</p>
  </div>
</body>
</html>
`;
}

function categoryBody(category: CategoryDef, products: GeoProduct[]): string {
  const items = products
    .map(
      (p) =>
        `<li><a href="${productUrl(p)}"><span class="p-name">${escapeHtml(
          p.name
        )}</span><span class="p-price">${formatBRL(p.price)}</span></a></li>`
    )
    .join("\n      ");

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(category.name)} — ${STORE_NAME}</title>
  <meta name="description" content="${escapeHtml(
    category.name
  )} na ${STORE_NAME} — ${escapeHtml(STORE_DESCRIPTION)}." />
  <link rel="canonical" href="${categoryUrl(category.slug)}" />
  <link rel="icon" href="/assets/favicon.svg" type="image/svg+xml" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="${STORE_NAME}" />
  <meta property="og:title" content="${escapeHtml(
    category.name
  )} — ${STORE_NAME}" />
  <meta property="og:url" content="${categoryUrl(category.slug)}" />
  ${jsonLdScript(categoryGraph(category, products))}
  <style>${CSS}</style>
</head>
<body>
  <div class="container">
    <a class="brand" href="/"><span>${STORE_NAME}</span><small>${escapeHtml(
      STORE_DESCRIPTION
    )}</small></a>
    <nav class="crumbs" aria-label="breadcrumb"><a href="/">Loja</a> &nbsp;/&nbsp; <span>${escapeHtml(
      category.name
    )}</span></nav>
    <h1>${escapeHtml(category.name)}</h1>
    <p class="desc">${products.length} ${
      products.length === 1 ? "produto" : "produtos"
    } nesta categoria.</p>
    <ul class="list">
      ${items}
    </ul>
  </div>
</body>
</html>
`;
}

export function renderProductPage(p: GeoProduct): string {
  return productBody(p);
}

export function renderCategoryPage(
  category: CategoryDef,
  products: GeoProduct[]
): string {
  return categoryBody(category, products);
}

function sitemapEntry(loc: string, lastmod?: string): string {
  const lm = lastmod
    ? `\n    <lastmod>${lastmod}</lastmod>`
    : "";
  return `  <url>\n    <loc>${loc}</loc>${lm}\n  </url>`;
}

export function renderSitemap(
  products: GeoProduct[],
  categories: CategoryDef[],
  homeLastmod: string
): string {
  const entries: string[] = [];
  entries.push(sitemapEntry(`${BASE_URL}/`, homeLastmod));
  for (const c of categories) {
    entries.push(sitemapEntry(categoryUrl(c.slug), homeLastmod));
  }
  for (const p of products) {
    entries.push(sitemapEntry(productUrl(p), p.lastmod));
  }
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    entries.join("\n") +
    `\n</urlset>\n`
  );
}

export function renderRobots(): string {
  return `# Permitimos buscadores e rastreadores de resposta de IA (indexação/visibilidade) e bloqueamos apenas os rastreadores de treinamento, mantendo /checkout/ fechado para todos por conter dados de pedido.

# Buscadores e rastreadores de resposta de IA (permitidos, exceto checkout)
User-agent: Googlebot
User-agent: Bingbot
User-agent: OAI-SearchBot
User-agent: Claude-SearchBot
User-agent: PerplexityBot
Disallow: /checkout/

# Rastreadores de treinamento (bloqueados)
User-agent: GPTBot
User-agent: ClaudeBot
User-agent: CCBot
User-agent: Google-Extended
Disallow: /

Sitemap: ${BASE_URL}/sitemap.xml
`;
}

export function renderLlms(
  products: GeoProduct[],
  categories: CategoryDef[]
): string {
  const lines: string[] = [];
  lines.push(`# ${STORE_NAME}`);
  lines.push("");
  lines.push(
    `> ${STORE_DESCRIPTION} — e-commerce headless publicado na AWS. Catálogo com ${products.length} produtos em ${categories.length} categorias.`
  );
  lines.push("");
  lines.push("## Categorias");
  for (const c of categories) {
    lines.push(`- [${c.name}](${categoryUrl(c.slug)})`);
  }
  lines.push("");
  lines.push("## Produtos");
  for (const p of products) {
    lines.push(
      `- [${p.name}](${productUrl(p)}) — ${formatBRL(p.price)} (${p.categoryName})`
    );
  }
  lines.push("");
  lines.push("## Catálogo");
  lines.push(
    `- [catalog.json](${BASE_URL}/catalog.json) — catálogo completo em JSON (id, nome, descrição, preço, moeda, disponibilidade, URL, imagem e atributos).`
  );
  lines.push("");
  lines.push("## FAQ");
  lines.push(
    "As perguntas frequentes de cada produto estão embutidas na própria página de produto (estruturadas como `FAQPage`). Por exemplo:"
  );
  for (const p of products.slice(0, 3)) {
    lines.push(`- [${p.name} — perguntas frequentes](${productUrl(p)})`);
  }
  return lines.join("\n") + "\n";
}

export function renderCatalogJson(products: GeoProduct[]): string {
  const data = {
    name: STORE_NAME,
    currency: "BRL",
    products: products.map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description,
      price: p.price,
      currency: "BRL",
      availability: p.available ? "InStock" : "OutOfStock",
      url: productUrl(p),
      image: absoluteUrl(p.imageUrl),
      attributes: Object.fromEntries(
        fichaRows(p).map(([k, v]) => [k, v])
      ),
    })),
  };
  return JSON.stringify(data, null, 2) + "\n";
}

export function renderHomeBlock(): string {
  const graph = {
    "@context": "https://schema.org/",
    "@graph": [
      {
        "@type": "Organization",
        name: STORE_NAME,
        url: `${BASE_URL}/`,
        logo: `${BASE_URL}/assets/favicon.svg`,
        description: STORE_DESCRIPTION,
      },
      {
        "@type": "WebSite",
        name: STORE_NAME,
        url: `${BASE_URL}/`,
        inLanguage: "pt-BR",
      },
    ],
  };
  const alternate = `<link rel="alternate" type="application/json" href="${BASE_URL}/catalog.json" title="Catálogo (catalog.json)" />`;
  return `  <!-- geo:start (gerado por npm run geo:build — não edite manualmente) -->\n  ${alternate}\n  ${jsonLdScript(
    graph
  )}\n  <!-- geo:end -->`;
}
