/**
 * Orquestração da busca: tenta o embedding (com timeout); se falhar ou estourar,
 * cai para palavras-chave e marca o `mode`. Nunca propaga o erro do Bedrock.
 */
import { hybridSearch, keywordFallback, type HybridOptions } from "./hybrid.js";
import { withTimeout } from "./timeout.js";
import type { ProductEmbedding, SearchOutcome } from "./types.js";

export interface RunSearchOptions extends HybridOptions {
  embedTimeoutMs: number;
}

export type EmbedQuery = (text: string) => Promise<number[]>;

export async function runSearch(
  query: string,
  products: readonly ProductEmbedding[],
  opts: RunSearchOptions,
  embedQuery: EmbedQuery,
): Promise<SearchOutcome> {
  let vector: number[];
  try {
    vector = await withTimeout(embedQuery(query), opts.embedTimeoutMs);
  } catch {
    return keywordFallback(query, products, opts.limit);
  }
  return hybridSearch(vector, query, products, opts);
}
