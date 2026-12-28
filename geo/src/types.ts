/**
 * Tipos do gerador GEO. `GeoProduct` é o produto já fundido (fonte factual do
 * catálogo + dados aprovados do enriquecimento) pronto para renderizar.
 */

export interface FaqItem {
  pergunta: string;
  resposta: string;
}

/** Registro de enriquecimento (`data/enriched/<id>.json`). */
export interface Enrichment {
  produtoId: string;
  resumoCurto: string;
  descricaoGeo: string;
  usosSugeridos: string[];
  termosDeBusca: string[];
  perguntasFrequentes: FaqItem[];
  /**
   * Mapa chave → valor (string factível ou `null` quando a ficha não traz o
   * dado). Chaves esperadas: categoria, unidadeMedida, preco, material,
   * capacidade, origem, peso, notasSensoriais, certificacao, alergenos.
   */
  atributos: Record<string, string | null>;
  metadados: {
    geradoPorIA: boolean;
    modeloId: string;
    promptVersion: string;
    geradoEm: string;
  };
}

export interface GeoProduct {
  id: string;
  categoryId: string;
  categoryName: string;
  categorySlug: string;
  name: string;
  /** Descrição factual (catálogo) — usada no JSON-LD e no corpo. */
  description: string;
  /** Preço normalizado para string com 2 casas ("16.50"). */
  price: string;
  quantity: number;
  unitMeasure: string;
  /** URL relativa da imagem (`assets/img/imgN.jpg`). */
  imageUrl: string;
  slug: string;
  /** Resumo curto (≤160 chars) — meta description. */
  resumoCurto: string;
  /** Descrição enriquecida (parágrafos) — seção de descrição. */
  descricaoGeo: string;
  faq: FaqItem[];
  atributos: Record<string, string | null>;
  /** `YYYY-MM-DD` do enriquecimento (lastmod do sitemap). */
  lastmod: string;
  available: boolean;
}
