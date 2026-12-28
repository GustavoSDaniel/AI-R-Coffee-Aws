/**
 * Fixtures dos testes de enriquecimento (fonte factual + saídas boas e
 * deliberadamente alucinadas). Nenhum teste chama o Bedrock — usam estes dados.
 */
import type { ProductSource } from "../src/types.js";
import type { ProductEnrichment } from "../src/schema.js";

export const cappuccinoSource: ProductSource = {
  id: "6493ebb8-e5e2-46c1-b05b-103f6b54d2e2",
  categoryId: "0cc5fb9e-93a6-4251-ac87-0ba755d729d2",
  categoryName: "Café",
  name: "Cappuccino de Avelã",
  description:
    "Equilíbrio perfeito entre café, leite vaporizado, muita espuma e um toque artesanal de xarope de avelã.",
  price: "16.50",
  quantity: 999999,
  unitMeasure: "UN",
  imageUrl: "assets/img/img1.jpg",
};

export const tamperSource: ProductSource = {
  id: "27c4d899-becb-4546-af0b-8953f3d68134",
  categoryId: "6356afbf-81b4-4322-8f04-d2fa86a44176",
  categoryName: "Acessórios",
  name: "Tamper 58mm Madeira Nobre",
  description:
    "Aperte o pó no porta-filtro com precisão. Base em inox flat e cabo ergonômico.",
  price: "160.00",
  quantity: 999999,
  unitMeasure: "UN",
  imageUrl: "assets/img/img15.jpg",
};

/** Saída 100% fundamentada na ficha (genérica, derivada do source) — deve PASSAR. */
export function makeGoodEnrichment(source: ProductSource): ProductEnrichment {
  const por =
    source.unitMeasure === "KIT"
      ? "kit"
      : "unidade";
  return {
    produtoId: source.id,
    resumoCurto: `${source.name}: ${source.description}`.slice(0, 160),
    descricaoGeo: `${source.name}. ${source.description}\n\nUm item da categoria ${source.categoryName}, vendido por ${por}.`,
    usosSugeridos: ["Para o dia a dia", "Para presentear"],
    termosDeBusca: [
      source.name.toLowerCase(),
      "presente",
      source.categoryName.toLowerCase(),
    ],
    perguntasFrequentes: [
      { pergunta: "Qual é o preço?", resposta: `O preço é ${source.price}.` },
      {
        pergunta: "É vendido por unidade ou kit?",
        resposta: `Por ${por} (${source.unitMeasure}).`,
      },
      { pergunta: "Qual é o produto?", resposta: source.name },
    ],
    atributos: {
      categoria: source.categoryName,
      unidadeMedida: source.unitMeasure,
      preco: source.price,
      material: null,
      capacidade: null,
      origem: null,
      peso: null,
      notasSensoriais: null,
      certificacao: null,
      alergenos: null,
    },
    metadados: {
      geradoPorIA: true,
      modeloId: "amazon.nova-micro-v1:0",
      promptVersion: "1.0.0",
      geradoEm: "2026-12-24T00:00:00.000Z",
    },
  };
}

/**
 * Saída DELIBERADAMENTE alucinada — deve ser REPROVADA pelo grounding:
 *  - `atributos.peso = "250g"` (250 não está na ficha);
 *  - `atributos.origem = "Serra da Mantiqueira"` (origem inventada);
 *  - `descricaoGeo` com "500ml" (capacidade inventada);
 *  - `usosSugeridos` com "por 3 minutos" (número inventado).
 */
export function makeHallucinatedEnrichment(
  source: ProductSource
): ProductEnrichment {
  const enr = makeGoodEnrichment(source);
  enr.atributos = {
    ...enr.atributos,
    peso: "250g",
    origem: "Serra da Mantiqueira",
  };
  enr.descricaoGeo =
    enr.descricaoGeo + "\n\nServido em embalagem de 500ml.";
  enr.usosSugeridos = [
    ...enr.usosSugeridos,
    "Preparar em casa por 3 minutos",
  ];
  return enr;
}
