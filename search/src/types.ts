/**
 * Tipos do índice de vetores e da resposta de busca.
 *
 * O índice guarda, por produto, o que a Lambda precisa para pontuar sem
 * re-embedar nada: o nome, os termos de busca aprovados e o vetor normalizado.
 * O `textHash` é a chave de idempotência do gerador (só reembeda quando o texto
 * do produto mudar).
 */

export interface ProductEmbedding {
  id: string;
  name: string;
  terms: string[];
  textHash: string;
  vector: number[];
}

export interface SearchIndex {
  schema: "embeddings.v1";
  modelId: string;
  dimensions: number;
  generatedAt: string;
  count: number;
  products: ProductEmbedding[];
}

export interface SearchResult {
  id: string;
  score: number;
}

export type SearchMode = "hybrid" | "keyword-fallback";

export interface SearchOutcome {
  results: SearchResult[];
  mode: SearchMode;
}
