/**
 * Geração de slug. **Deve** ser idêntica ao algoritmo usado pelo frontend
 * (`Utils.slugify` em `frontend/js/utils.js`) e pelos slugs históricos já
 * publicados (`docs/rastreabilidade-jsonld.md`): minúsculas, sem acento,
 * não-alfanuméricos viram `-` e os extremos são aparados.
 */
export function slugify(input: string): string {
  return String(input ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
