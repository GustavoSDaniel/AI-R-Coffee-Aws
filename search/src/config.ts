/**
 * Caminhos e configuração central da busca semântica (Desafio 2).
 *
 * Os caminhos são resolvidos a partir de `import.meta.url`, então os scripts
 * funcionam independentemente do diretório de trabalho. Os valores sensíveis
 * (modelo, dimensões, limiares, timeouts) têm default e podem ser sobrescritos
 * por variáveis de ambiente — o CDK injeta os mesmos nomes na Lambda.
 */
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const SRC_DIR = dirname(fileURLToPath(import.meta.url));
/** Raiz do repositório. */
export const ROOT_DIR = resolve(SRC_DIR, "../..");

export const PRODUCTS_FILE = resolve(ROOT_DIR, "frontend/products.json");
export const DATA_ENRICHED_DIR = resolve(ROOT_DIR, "data/enriched");
export const INDEX_FILE = resolve(ROOT_DIR, "search/embeddings.v1.json");

/** Região do projeto (us-east-1). */
export const REGION = process.env.AWS_REGION ?? "us-east-1";

/** Modelo de embeddings (BEDROCK.md §2 / decisão D5). */
export const EMBEDDING_MODEL_ID =
  process.env.EMBEDDING_MODEL_ID ?? "amazon.titan-embed-text-v2:0";

/**
 * Dimensão do vetor. Titan V2 aceita 256/512/1024; usamos 1024 porque, no
 * catálogo pequeno (25 itens), 256 dilui o poder discriminativo do modelo
 * multilíngue e não separa consulta em inglês de consulta fora de domínio.
 * O custo é o mesmo (Titan cobra por token de entrada, não por dimensão).
 */
export const EMBEDDING_DIMENSIONS = intEnv("EMBEDDING_DIMENSIONS", 1024);

/** Pede vetores já normalizados ao Bedrock (reforçado localmente em `vector.ts`). */
export const EMBED_NORMALIZE = true;

/**
 * Limiar mínimo de relevância semântica (gate de recall, calibrado para 1024
 * dims). Abaixo disso e sem casar palavra-chave, o produto é descartado — é o
 * que derruba consultas fora de domínio ("ração para cachorro", cosseno ~0,10)
 * sem derrubar sinônimos nem erros de digitação.
 */
export const MIN_RELEVANCE_COSINE = floatEnv("MIN_RELEVANCE_COSINE", 0.16);

/**
 * Limiar de confiança semântica para o ranking (RRF): só produtos com cosseno
 * acima disso entram na lista semântica. Abaixo disso o cosseno é ruído (ex.:
 * inglês não mapeado, ~0,22–0,24) e o ranking passa a ser dominado pelo sinal
 * lexical (nome + termosDeBusca, com expansão de sinônimos).
 */
export const SEMANTIC_RANK_THRESHOLD = floatEnv("SEMANTIC_RANK_THRESHOLD", 0.25);

/** Timeout curto da chamada de embedding (a busca cai para palavra-chave). */
export const EMBED_TIMEOUT_MS = intEnv("EMBED_TIMEOUT_MS", 2000);

/** Tamanho do cache LRU de embeddings de consulta. */
export const CACHE_SIZE = intEnv("SEARCH_CACHE_SIZE", 100);

/** Constante k do Reciprocal Rank Fusion. */
export const RRF_K = floatEnv("RRF_K", 60);

/** Bucket privado do índice (injetado pelo CDK; vazio em execução local). */
export const INDEX_BUCKET = process.env.SEARCH_INDEX_BUCKET ?? "";

/** Chave do objeto de índice no bucket. */
export const INDEX_KEY = process.env.SEARCH_INDEX_KEY ?? "embeddings.v1.json";

function intEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  const n = raw == null ? NaN : Number(raw);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

function floatEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  const n = raw == null ? NaN : Number(raw);
  return Number.isFinite(n) ? n : fallback;
}
