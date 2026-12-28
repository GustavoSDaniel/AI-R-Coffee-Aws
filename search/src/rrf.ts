/**
 * Reciprocal Rank Fusion — combina vários rankings (cosseno + palavras-chave)
 * somando `1 / (k + rank)`. k=60 é o valor padrão da literatura.
 */
export function reciprocalRankFusion(
  rankedIds: readonly (readonly string[])[],
  k = 60,
): Map<string, number> {
  const fused = new Map<string, number>();
  for (const list of rankedIds) {
    list.forEach((id, i) => {
      fused.set(id, (fused.get(id) ?? 0) + 1 / (k + i + 1));
    });
  }
  return fused;
}
