/**
 * Leitura e fusão da fonte de dados aprovada: `frontend/products.json`
 * (ficha técnica factual) + `data/enriched/<id>.json` (enriquecimento aprovado).
 *
 * Só campos presentes nessas duas fontes entram no `GeoProduct` — o gerador não
 * inventa nada (origem, notas, certificação etc. continuam ausentes quando `null`).
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CATEGORIES,
  DATA_ENRICHED_DIR,
  PRODUCTS_FILE,
  type CategoryDef,
} from "./config.js";
import { slugify } from "./slug.js";
import type { Enrichment, GeoProduct } from "./types.js";

interface RawProduct {
  id: string;
  categoryId: string;
  name: string;
  description: string;
  quantity?: number;
  unitMeasure: string;
  price: number | string;
  imageUrl?: string;
  active?: boolean;
}

const CATEGORY_BY_ID = new Map<string, CategoryDef>(
  CATEGORIES.map((c) => [c.id, c])
);

export function categoryOf(categoryId: string): CategoryDef {
  const cat = CATEGORY_BY_ID.get(categoryId);
  if (!cat) throw new Error(`Categoria desconhecida: ${categoryId}`);
  return cat;
}

/** Produtos ativos (o gerador só publica produtos ativos). */
export function loadCatalog(): RawProduct[] {
  const raw = JSON.parse(readFileSync(PRODUCTS_FILE, "utf8")) as {
    content: RawProduct[];
  };
  return raw.content.filter((p) => p.active !== false);
}

export function loadEnrichment(productId: string): Enrichment | undefined {
  const path = join(DATA_ENRICHED_DIR, `${productId}.json`);
  if (!existsSync(path)) return undefined;
  return JSON.parse(readFileSync(path, "utf8")) as Enrichment;
}

function toPrice(value: number | string): string {
  return typeof value === "number" ? value.toFixed(2) : String(value);
}

export function loadGeoProducts(): GeoProduct[] {
  return loadCatalog().map((p) => {
    const cat = categoryOf(p.categoryId);
    const enr = loadEnrichment(p.id);
    const price = toPrice(p.price);
    const quantity = p.quantity ?? 0;
    const atributos = enr?.atributos ?? {};
    const geradoEm = enr?.metadados?.geradoEm ?? "";
    return {
      id: p.id,
      categoryId: p.categoryId,
      categoryName: cat.name,
      categorySlug: cat.slug,
      name: p.name,
      description: p.description,
      price,
      quantity,
      unitMeasure: p.unitMeasure,
      imageUrl: p.imageUrl ?? "",
      slug: slugify(p.name),
      // Fallbacks derivados da ficha (usados só se não houver enriquecimento).
      resumoCurto: enr?.resumoCurto ?? p.description.slice(0, 160),
      descricaoGeo: enr?.descricaoGeo ?? p.description,
      faq: enr?.perguntasFrequentes ?? [],
      atributos,
      lastmod: geradoEm.slice(0, 10),
      available: quantity > 0,
    };
  });
}

export function groupByCategory(
  products: GeoProduct[]
): Map<string, GeoProduct[]> {
  const map = new Map<string, GeoProduct[]>();
  for (const p of products) {
    const list = map.get(p.categorySlug) ?? [];
    list.push(p);
    map.set(p.categorySlug, list);
  }
  return map;
}
