/**
 * Normalização e tokenização de texto para a pontuação por palavras-chave.
 *
 * `normalize` remove acentos (NFD + strip de diacríticos) e passa para
 * minúsculas — a mesma regra já usada no frontend (`Utils.normalize`) e no
 * gerador GEO, para que "Café" == "cafe" == "CAFÉ".
 *
 * `tokenize` quebra em tokens alfanuméricos (>= 2 caracteres) e descarta
 * stopwords. A pontuação casa **palavras inteiras** (ver `keyword.ts`), então uma
 * preposição como "de" casaria "Cappuccino **de** Avelã" e "Moedor Manual **de**
 * Cerâmica", e "para" casaria "acessórios **para** café" — derrubando a detecção
 * de consulta fora de domínio ("fones de ouvido", "ração para cachorro").
 */

const STOPWORDS = new Set([
  // Português (artigos, preposições, conjunções, pronomes átonos).
  "de", "do", "da", "dos", "das", "em", "no", "na", "nos", "nas",
  "para", "pra", "com", "por", "um", "uma", "uns", "umas",
  "ao", "aos", "ou", "se", "que", "como", "mas", "nao",
  "sem", "sob", "sobre", "entre", "ate", "pois", "quando", "onde",
  "pelo", "pela", "pelos", "pelas",
  // Inglês.
  "the", "and", "or", "for", "of", "to", "with", "in", "on", "at",
  "by", "an", "is", "are", "was", "be", "it", "as", "this", "that", "from",
]);

export function normalize(value: string): string {
  return String(value ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/** Quebra em tokens alfanuméricos com pelo menos 2 caracteres, sem stopwords. */
export function tokenize(value: string): string[] {
  return normalize(value)
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t));
}
