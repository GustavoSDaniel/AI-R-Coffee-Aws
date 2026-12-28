/**
 * Álgebra de vetores mínima para a busca por cosseno. Os vetores do índice são
 * normalizados na geração (`embed:catalog`) e o Bedrock também normaliza a
 * consulta, então `cosine` sobre vetores normalizados vira um produto escalar.
 */

export function dot(a: readonly number[], b: readonly number[]): number {
  const n = Math.min(a.length, b.length);
  let s = 0;
  for (let i = 0; i < n; i++) s += a[i] * b[i];
  return s;
}

export function magnitude(v: readonly number[]): number {
  let s = 0;
  for (const x of v) s += x * x;
  return Math.sqrt(s);
}

/** Cosseno entre dois vetores (0 se algum deles for nulo). */
export function cosine(a: readonly number[], b: readonly number[]): number {
  const ma = magnitude(a);
  const mb = magnitude(b);
  if (!ma || !mb) return 0;
  return dot(a, b) / (ma * mb);
}

/** Normaliza um vetor para norma 1 (copia se já for nulo). */
export function normalize(v: readonly number[]): number[] {
  const m = magnitude(v);
  if (!m) return v.slice();
  return v.map((x) => x / m);
}
