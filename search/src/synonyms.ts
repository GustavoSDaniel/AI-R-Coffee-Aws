/**
 * Expansão de sinônimos/tradução da consulta (config de relevância de busca,
 * não é dado de produto). O catálogo e os `termosDeBusca` aprovados são pt-BR,
 * mas o Titan é multilíngue e a busca recebe consultas em outros idiomas — a
 * ponte lexical é feita aqui, sobre tokens já normalizados (sem acento/minúscula).
 *
 * Dois regimes, com semânticas diferentes:
 * - **Tradução (inglês → pt-BR)**: o token em inglês NÃO é vocabulário do
 *   catálogo, então ele é **substituído** (não somado). Manter o token cru faria
 *   "coffee" casar o literal "coffee" em nomes como "Irish Coffee" e desviar a
 *   relevância de "grinder" → "moedor". As chaves em `REPLACE_KEYS` são descartadas.
 * - **Sinônimo (pt-BR ↔ pt-BR)**: os dois lados são vocabulário aprovado, então
 *   o token original é mantido e o sinônimo é somado.
 *
 * Escopo mantido mínimo e deliberado: cobre os casos do smoke (inglês → pt-BR e
 * sinônimos pt-BR). Toda entrada aqui precisa ter respaldo num termo aprovado do
 * catálogo; não inventa informação de produto.
 */

export const SYNONYMS: Record<string, readonly string[]> = {
  // Inglês → português (substituição, ver doc acima).
  coffee: ["cafe"],
  grinder: ["moedor", "moagem"],
  maker: ["cafeteira"],
  brewer: ["cafeteira", "coador"],
  gift: ["presente"],
  tea: ["cha"],
  // Sinônimos / variações pt-BR (soma; o tokenizador já remove acentos).
  viagem: ["portatil"],
  portatil: ["viagem"],
  presente: ["brinde"],
  brinde: ["presente"],
};

/** Chaves cujo token original é vocabulário de outro idioma e deve ser descartado. */
const REPLACE_KEYS = new Set([
  "coffee",
  "grinder",
  "maker",
  "brewer",
  "gift",
  "tea",
]);

/** Expande os tokens: sinônimos pt-BR somam; traduções substituem o original. */
export function expandTokens(tokens: readonly string[]): string[] {
  const out: string[] = [];
  for (const token of tokens) {
    const synonyms = SYNONYMS[token];
    if (!synonyms) {
      out.push(token);
      continue;
    }
    if (!REPLACE_KEYS.has(token)) out.push(token);
    for (const syn of synonyms) {
      if (!out.includes(syn)) out.push(syn);
    }
  }
  return out;
}
