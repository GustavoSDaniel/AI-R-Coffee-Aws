/**
 * Texto a embedar por produto — a fonte única e determinística usada pelo
 * gerador `embed:catalog`. Ordem fixa dos campos (o hash de idempotência depende
 * dela):
 *
 *   nome + categoria + resumoCurto + descricaoGeo + termosDeBusca + atributos
 *
 * Sem preço nem estoque: `atributos.preco` é descartado (e `categoria`, por já
 * entrar como `categoryName`). A quantidade em estoque nunca faz parte do texto.
 */
import type { SearchableProduct } from "./data.js";

const EXCLUDED_ATTRIBUTES = new Set(["preco", "categoria"]);

export function buildProductText(p: SearchableProduct): string {
  const parts: string[] = [
    p.name,
    p.categoryName,
    p.resumoCurto,
    p.descricaoGeo,
    ...(p.termosDeBusca ?? []),
  ];

  for (const [key, value] of Object.entries(p.atributos ?? {})) {
    if (EXCLUDED_ATTRIBUTES.has(key)) continue;
    if (value == null || String(value).trim() === "") continue;
    parts.push(`${key}: ${value}`);
  }

  return parts.filter((s) => s != null && s.trim() !== "").join("\n");
}
