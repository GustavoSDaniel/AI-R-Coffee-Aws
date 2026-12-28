/**
 * Leitura da fonte aprovada do catálogo: `frontend/products.json` (ficha
 * factual) + `data/enriched/<id>.json` (enriquecimento aprovado). Só produtos
 * ativos entram no índice (mesma regra do gerador GEO).
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DATA_ENRICHED_DIR, PRODUCTS_FILE } from "./config.js";

const CATEGORY_NAMES: Record<string, string> = {
  "0cc5fb9e-93a6-4251-ac87-0ba755d729d2": "Café",
  "6356afbf-81b4-4322-8f04-d2fa86a44176": "Acessórios",
  "a53f6849-37eb-4450-a7ca-dd00a22b68f9": "Lifestyle",
};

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

interface Enrichment {
  resumoCurto?: string;
  descricaoGeo?: string;
  termosDeBusca?: string[];
  atributos?: Record<string, string | null>;
}

/** Produto pronto para gerar o texto de embedding (sem preço nem estoque). */
export interface SearchableProduct {
  id: string;
  name: string;
  categoryName: string;
  resumoCurto: string;
  descricaoGeo: string;
  termosDeBusca: string[];
  atributos: Record<string, string | null>;
  active: boolean;
}

function loadEnrichment(id: string): Enrichment {
  const path = join(DATA_ENRICHED_DIR, `${id}.json`);
  if (!existsSync(path)) return {};
  return JSON.parse(readFileSync(path, "utf8")) as Enrichment;
}

export function loadSearchableProducts(): SearchableProduct[] {
  const raw = JSON.parse(readFileSync(PRODUCTS_FILE, "utf8")) as {
    content: RawProduct[];
  };
  return raw.content
    .filter((p) => p.active !== false)
    .map((p) => {
      const enr = loadEnrichment(p.id);
      return {
        id: p.id,
        name: p.name,
        categoryName: CATEGORY_NAMES[p.categoryId] ?? "Desconhecida",
        resumoCurto: enr.resumoCurto ?? p.description.slice(0, 160),
        descricaoGeo: enr.descricaoGeo ?? p.description,
        termosDeBusca: enr.termosDeBusca ?? [],
        atributos: enr.atributos ?? {},
        active: p.active !== false,
      };
    });
}
