/**
 * Caminhos e configuração central do gerador GEO (Desafio 2).
 *
 * Os caminhos são resolvidos a partir de `import.meta.url`, de modo que os
 * scripts funcionam independentemente do diretório de trabalho (`npm run` a
 * partir da raiz do repositório).
 */
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const SRC_DIR = dirname(fileURLToPath(import.meta.url));
/** Raiz do repositório. */
export const ROOT_DIR = resolve(SRC_DIR, "../..");
/** Diretório do site estático (deploy do CDK). */
export const FRONTEND_DIR = resolve(ROOT_DIR, "frontend");
/** Fonte factual do catálogo (a mesma consumida pelo frontend). */
export const PRODUCTS_FILE = resolve(FRONTEND_DIR, "products.json");
/** Dados aprovados do enriquecimento (Bedrock). */
export const DATA_ENRICHED_DIR = resolve(ROOT_DIR, "data/enriched");

/**
 * Domínio público da loja (CloudFront). Todos os artefatos usam a mesma base
 * (canonical, OG, JSON-LD, sitemap, llms.txt, catalog.json). Sobrescrevível via
 * `GEO_BASE_URL` (útil em testes e ao trocar de distribuição).
 */
export const BASE_URL = (
  process.env.GEO_BASE_URL ?? "https://d2mk8vsha3k8r9.cloudfront.net"
).replace(/\/+$/, "");

export const STORE_NAME = "AI/R Coffee";
/** Tagline da loja (presente no rodapé/index.html) — resumo factual. */
export const STORE_DESCRIPTION = "Café, acessórios e brindes";

export interface CategoryDef {
  id: string;
  name: string;
  slug: string;
}

/** IDs fixos do seed (`infra/lib/api-stack.ts`), com o slug usado nas páginas. */
export const CATEGORIES: CategoryDef[] = [
  { id: "0cc5fb9e-93a6-4251-ac87-0ba755d729d2", name: "Café", slug: "cafe" },
  {
    id: "6356afbf-81b4-4322-8f04-d2fa86a44176",
    name: "Acessórios",
    slug: "acessorios",
  },
  {
    id: "a53f6849-37eb-4450-a7ca-dd00a22b68f9",
    name: "Lifestyle",
    slug: "lifestyle",
  },
];
