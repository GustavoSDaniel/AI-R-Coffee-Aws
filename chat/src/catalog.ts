/**
 * Catálogo aprovado para o `buscar_produtos` — fonte única de preço, estoque
 * (disponibilidade) e atributos citados pelo agente.
 *
 * Carrega o `frontend/catalog.json` gerado por `npm run geo:build` (o mesmo
 * artefato que alimenta as páginas estáticas GEO). O esbuild embute o JSON no
 * bundle da Lambda, então não há chamada a S3/HTTP para enriquecer o produto:
 * a busca (`search` do P4) devolve os ids e aqui se faz o lookup.
 */
import catalogData from "../../frontend/catalog.json";

interface CatalogProduct {
  id: string;
  name: string;
  description?: string;
  price?: string | number;
  currency?: string;
  availability?: string;
  url?: string;
  image?: string;
  attributes?: Record<string, string | null>;
}

interface CatalogFile {
  name?: string;
  currency?: string;
  products?: CatalogProduct[];
}

const catalog = catalogData as CatalogFile;

const byId = new Map<string, CatalogProduct>(
  (catalog.products ?? []).map((p) => [p.id, p]),
);

/** Produto enriquecido devolvido ao modelo dentro de `buscar_produtos`. */
export interface ProductInfo {
  id: string;
  name: string;
  price: string;
  currency: string;
  availability: string;
  attributes: Record<string, string | null>;
  /** URL da imagem (absoluta) quando o catálogo aprovado traz. */
  image?: string;
}

/**
 * Resolve os ids ranqueados pela busca para os dados aprovados do catálogo.
 * Produtos que não existem no catálogo são descartados (não inventa nada).
 */
function toProductInfo(p: CatalogProduct): ProductInfo {
  return {
    id: p.id,
    name: p.name,
    price: String(p.price ?? ""),
    currency: p.currency ?? catalog.currency ?? "BRL",
    availability: p.availability ?? "InStock",
    attributes: p.attributes ?? {},
    image: p.image,
  };
}

export function enrichProducts(ids: readonly string[]): ProductInfo[] {
  const out: ProductInfo[] = [];
  for (const id of ids) {
    const p = byId.get(id);
    if (!p) continue;
    out.push(toProductInfo(p));
  }
  return out;
}

/** Preço numérico para ordenação; `Infinity` quando ausente/ilegível. */
function numericPrice(p: CatalogProduct): number {
  const raw = String(p.price ?? "").trim();
  if (!raw) return Number.POSITIVE_INFINITY;
  const cleaned = raw.replace(/[^\d.,]/g, "");
  // Formato brasileiro (vírgula decimal): normaliza "1.299,90" → 1299.9.
  const normalized = cleaned.includes(",")
    ? cleaned.replace(/\./g, "").replace(",", ".")
    : cleaned;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : Number.POSITIVE_INFINITY;
}

/**
 * Todos os produtos do catálogo ordenados por preço (asc/desc), até `limit`.
 * Usado por `buscar_produtos` para responder intenções de ordenação por preço
 * ("quais os itens mais baratos?") — a busca semântica ranqueia por
 * relevância, não por preço, então essas consultas precisam de caminho próprio.
 */
export function productsByPrice(
  ascending: boolean,
  limit: number,
): ProductInfo[] {
  return (catalog.products ?? [])
    .map((p) => ({ info: toProductInfo(p), key: numericPrice(p) }))
    .sort((a, b) => (ascending ? a.key - b.key : b.key - a.key))
    .slice(0, limit)
    .map((x) => x.info);
}

/** Número de produtos no catálogo embutido (para logs/testes). */
export const catalogSize = byId.size;
