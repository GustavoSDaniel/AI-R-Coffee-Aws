/**
 * Busca híbrida: cosseno (semântica) + palavras-chave (nome/termosDeBusca),
 * combinadas por Reciprocal Rank Fusion, com um limiar mínimo de relevância.
 */
import { cosine } from "./vector.js";
import { keywordScore } from "./keyword.js";
import { reciprocalRankFusion } from "./rrf.js";
import type { ProductEmbedding, SearchOutcome } from "./types.js";

export interface HybridOptions {
  minRelevanceCosine: number;
  rrfK: number;
  limit: number;
  /**
   * Limiar de confiança semântica para o RRF: só produtos com cosseno >= este
   * valor entram na lista de ranking por cosseno. Abaixo disso o cosseno é ruído
   * (consulta multilíngue/fora de domínio) e o ranking passa a ser dominado pelo
   * sinal lexical. Distinto do `minRelevanceCosine` (que é o gate de recall).
   */
  semanticRankThreshold: number;
}

const round = (n: number) => Math.round(n * 1e6) / 1e6;

export function cosineScores(
  queryVec: readonly number[],
  products: readonly ProductEmbedding[],
): Map<string, number> {
  return new Map(products.map((p) => [p.id, cosine(queryVec, p.vector)]));
}

export function keywordScores(
  query: string,
  products: readonly ProductEmbedding[],
): Map<string, number> {
  return new Map(products.map((p) => [p.id, keywordScore(query, p.name, p.terms)]));
}

export function hybridSearch(
  queryVec: readonly number[],
  query: string,
  products: readonly ProductEmbedding[],
  opts: HybridOptions,
): SearchOutcome {
  const cos = cosineScores(queryVec, products);
  const kw = keywordScores(query, products);

  // Ranking por cosseno considera apenas o sinal semântico forte (>= limiar de
  // confiança); os demais não contribuem para essa lista.
  const cosRank = products
    .filter((p) => (cos.get(p.id) ?? 0) >= opts.semanticRankThreshold)
    .map((p) => p.id)
    .sort((a, b) => (cos.get(b) ?? 0) - (cos.get(a) ?? 0));
  // Ranking lexical: só quem casou alguma palavra-chave.
  const kwRank = products
    .filter((p) => (kw.get(p.id) ?? 0) > 0)
    .map((p) => p.id)
    .sort((a, b) => (kw.get(b) ?? 0) - (kw.get(a) ?? 0));

  const fused = reciprocalRankFusion([cosRank, kwRank], opts.rrfK);

  const results = products
    // Limiar mínimo de relevância: cosseno suficiente OU palavra-chave casada.
    .filter(
      (p) => (cos.get(p.id) ?? 0) >= opts.minRelevanceCosine || (kw.get(p.id) ?? 0) > 0,
    )
    .map((p) => ({ id: p.id, score: round(fused.get(p.id) ?? 0) }))
    .sort(
      (a, b) =>
        b.score - a.score || (cos.get(b.id) ?? 0) - (cos.get(a.id) ?? 0),
    );

  return { results: results.slice(0, opts.limit), mode: "hybrid" };
}

/** Fallback lexical: só palavras-chave, sem Bedrock. */
export function keywordFallback(
  query: string,
  products: readonly ProductEmbedding[],
  limit: number,
): SearchOutcome {
  const kw = keywordScores(query, products);
  const results = products
    .filter((p) => (kw.get(p.id) ?? 0) > 0)
    .map((p) => ({ id: p.id, score: kw.get(p.id) ?? 0 }))
    .sort((a, b) => b.score - a.score);
  return { results: results.slice(0, limit), mode: "keyword-fallback" };
}
