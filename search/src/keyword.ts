/**
 * Pontuação por palavras-chave (sinal lexical da busca híbrida e o modo de
 * fallback). Pesquisa em `nome` e em `termosDeBusca`: o nome vale mais (2) que
 * os termos (1), e a pontuação é a soma sobre os tokens da consulta.
 */
import { expandTokens } from "./synonyms.js";
import { tokenize } from "./tokenize.js";

/**
 * Pontuação por palavras-chave. Casa **palavras inteiras** (token contra token),
 * nunca substrings: um `includes` faria "ração" casar "de**cor**ação" e devolver
 * produto para uma consulta fora de domínio. O nome vale mais (2) que os termos (1).
 */
export function keywordScore(
  query: string,
  name: string,
  terms: readonly string[],
): number {
  const tokens = expandTokens(tokenize(query));
  if (tokens.length === 0) return 0;

  const nameWords = new Set(tokenize(name));
  const termWords = new Set(tokenize((terms ?? []).join(" ")));
  let score = 0;
  for (const tok of tokens) {
    if (nameWords.has(tok)) score += 2;
    if (termWords.has(tok)) score += 1;
  }
  return score;
}
