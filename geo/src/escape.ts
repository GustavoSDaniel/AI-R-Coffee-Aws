/**
 * Escapes de segurança. Dois níveis:
 *  1. `escapeHtml` — para conteúdo visível (atributos/texto), evita XSS.
 *  2. `jsonLdScript` — serializa JSON e escapa `<` como `\u003c` (e `>`/`&`/
 *     U+2028/U+2029), de modo que um texto com `</script>` NUNCA quebre a
 *     página nem permita injeção via JSON-LD.
 */

export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Serializa `obj` em JSON-LD seguro. `JSON.stringify` já escapa aspas/barra;
 * aqui escapamos apenas os caracteres que podem quebrar o HTML ao redor do
 * `<script>`.
 */
export function jsonLdScript(obj: unknown): string {
  const body = JSON.stringify(obj)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
  return `<script type="application/ld+json">${body}</script>`;
}
