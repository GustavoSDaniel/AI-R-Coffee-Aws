/**
 * Tipos centrais do enriquecimento (Desafio 2).
 *
 * `ProductSource` é a única fonte factual ("ficha técnica") que alimenta o
 * modelo. NÃO existem, no catálogo atual, origem, notas sensoriais,
 * certificações, peso ou alérgenos — qualquer atributo fora dos campos abaixo
 * é invenção e deve ser reprovado pelo grounding check.
 */
export interface ProductSource {
  /** UUID do produto (em `frontend/products.json`). */
  id: string;
  /** UUID da categoria (PK real no DynamoDB: `CAT#<categoryId>`). */
  categoryId: string;
  /** Nome legível da categoria (resolvido a partir do seed do CDK). */
  categoryName: string;
  /** Nome do produto — fonte factual. */
  name: string;
  /** Descrição do produto — fonte factual. */
  description: string;
  /** Preço como string, exatamente como no catálogo ("16.50"). */
  price: string;
  /**
   * Quantidade em estoque. O valor `999999` é um placeholder do seed e NÃO é
   * factual: é excluído do grounding (ver `grounding.ts`).
   */
  quantity: number;
  /** Unidade de medida ("UN" ou "KIT"). */
  unitMeasure: string;
  /** URL da imagem. */
  imageUrl: string;
}

/** Resposta do Converse (Bedrock) já com os metadados de token. */
export interface ChatResult {
  text: string;
  inputTokens: number;
  outputTokens: number;
  /** Tempo de latência da chamada, em ms (para observabilidade do dry-run). */
  latencyMs: number;
}
