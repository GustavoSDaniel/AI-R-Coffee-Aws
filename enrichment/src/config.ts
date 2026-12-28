/**
 * Caminhos e configuração central do pipeline de enriquecimento.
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

export const PROMPT_FILE = resolve(ROOT_DIR, "prompts/enriquecimento.md");
export const PRODUCTS_FILE = resolve(ROOT_DIR, "frontend/products.json");
export const DATA_ENRICHED_DIR = resolve(ROOT_DIR, "data/enriched");
export const REVIEW_FILE = resolve(
  ROOT_DIR,
  "docs/desafio2/enriquecimento-revisao.md"
);

/** Região do projeto (us-east-1). Pode ser sobrescrita por AWS_REGION. */
export const REGION = process.env.AWS_REGION ?? "us-east-1";

/**
 * Modelo de chat de menor custo habilitado na conta (confirmado via
 * `list-foundation-models`). Pode ser sobrescrito por CHAT_MODEL_ID.
 */
export const CHAT_MODEL_ID =
  process.env.CHAT_MODEL_ID ?? "amazon.nova-micro-v1:0";

/** Temperatura baixa — a escrita deve ser determinística e sem invenção. */
export const TEMPERATURE = 0.2;
export const MAX_TOKENS = 1024;
