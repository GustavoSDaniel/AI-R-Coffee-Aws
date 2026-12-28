/**
 * Gerador do `rag-docs/catalogo-e-categorias.md`.
 *
 * Lê a MESMA fonte aprovada da busca semântica (`frontend/products.json` +
 * `data/enriched/`), então o documento nunca diverge do catálogo real — desde
 * que seja regenerado quando o catálogo mudar (`npm run rag:catalog`).
 *
 * Preço e estoque NÃO entram aqui de propósito: são voláteis e o agente deve
 * consultá-los ao vivo (decisão D2 do PLANO), não de um Markdown estático.
 */
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import {
  loadSearchableProducts,
  type SearchableProduct,
} from "../../search/src/data.js";
import { CATALOG_DOC_FILE } from "./config.js";

/** Descrições curtas e estáveis das 3 categorias (espelham o seed do CDK). */
const CATEGORY_DESCRIPTIONS: Record<string, string> = {
  "Café": "Bebidas à base de café, prontas para pedir.",
  "Acessórios": "Equipamentos e utensílios para preparar café em casa.",
  "Lifestyle": "Itens colecionáveis e de uso diário para quem gosta de café.",
};

/** Ordem estável de exibição das categorias. */
const CATEGORY_ORDER = ["Café", "Acessórios", "Lifestyle"];

/**
 * Atributos que NÃO entram no Markdown: `preco`/`estoque` são voláteis (o
 * agente consulta ao vivo) e `categoria` é redundante (já é o título da seção).
 */
const EXCLUDED_ATTR_KEYS = new Set(["preco", "estoque", "quantidade", "categoria"]);

/** Colapsa espaços/quebras para o texto não quebrar a lista Markdown. */
function clean(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** Gera o Markdown do catálogo (função pura, testável). */
export function generateCatalogMarkdown(revisionDate?: string): string {
  const products = loadSearchableProducts();
  const byCategory = new Map<string, SearchableProduct[]>();
  for (const p of products) {
    const list = byCategory.get(p.categoryName) ?? [];
    list.push(p);
    byCategory.set(p.categoryName, list);
  }

  const date = revisionDate ?? new Date().toISOString().slice(0, 10);
  const lines: string[] = [];
  lines.push("---");
  lines.push("title: Catálogo e categorias");
  lines.push(`revisao: ${date}`);
  lines.push("---");
  lines.push("");
  lines.push("# Catálogo e categorias");
  lines.push("");
  lines.push("Este arquivo é gerado automaticamente a partir do catálogo aprovado");
  lines.push("(`frontend/products.json` e `data/enriched/`). Não edite manualmente;");
  lines.push("regenera-se com `npm run rag:catalog`. Preços e disponibilidade são");
  lines.push("consultados ao vivo no site e não são reproduzidos aqui.");
  lines.push("");

  for (const cat of CATEGORY_ORDER) {
    const items = byCategory.get(cat) ?? [];
    if (items.length === 0) continue;
    lines.push(`## ${cat}`);
    lines.push("");
    lines.push(CATEGORY_DESCRIPTIONS[cat] ?? "");
    lines.push("");
    for (const p of items) {
      lines.push(`- **${clean(p.name)}** — ${clean(p.resumoCurto)}`);
      const attrs = Object.entries(p.atributos)
        .filter(
          ([k, v]) =>
            !EXCLUDED_ATTR_KEYS.has(k.toLowerCase()) &&
            v != null &&
            String(v).trim() !== ""
        )
        .map(([k, v]) => `${clean(k)}: ${clean(String(v))}`);
      if (attrs.length > 0) {
        lines.push(`  - Atributos: ${attrs.join("; ")}`);
      }
    }
    lines.push("");
  }

  return lines.join("\n") + "\n";
}

/** Escreve o catálogo em `rag-docs/catalogo-e-categorias.md`. */
export function writeCatalogDoc(): void {
  writeFileSync(CATALOG_DOC_FILE, generateCatalogMarkdown(), "utf8");
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  writeCatalogDoc();
  console.log(
    `catalogo-e-categorias.md gerado com ${loadSearchableProducts().length} produtos ativos.`
  );
}
