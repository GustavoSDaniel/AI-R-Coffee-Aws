/**
 * Implementações reais das duas ferramentas do agente.
 *
 * - `buscar_faq` — `Retrieve` na Knowledge Base (Bedrock), devolvendo os
 *   trechos acima do limiar de score com o título do documento de origem.
 * - `buscar_produtos` — reaproveita o `SearchEngine` do P4 (busca híbrida) e
 *   enriquece os ids com preço/disponibilidade/atributos do catálogo aprovado.
 *
 * O laço do agente (`agent.ts`) recebe essas funções como parâmetros, então os
 * testes podem injetar fakes e não precisam de Bedrock/S3 reais.
 */
import {
  BedrockAgentRuntimeClient,
  RetrieveCommand,
} from "@aws-sdk/client-bedrock-agent-runtime";
import {
  enrichProducts,
  productsByPrice,
  type ProductInfo,
} from "./catalog.js";
import { FAQ_MAX_RESULTS, FAQ_MIN_SCORE } from "./config.js";
import type { SearchEngine } from "../../search/src/engine.js";

export interface FaqChunk {
  title: string;
  text: string;
  score: number;
}

export interface FaqResult {
  trechos: FaqChunk[];
}

export interface ProdutosResult {
  produtos: ProductInfo[];
}

export type BuscarFaq = (pergunta: string) => Promise<FaqResult>;
export type BuscarProdutos = (consulta: string) => Promise<ProdutosResult>;

const TITLE_RE = /^---\s*\ntitle:\s*"?([^"\n]+?)"?\s*\n/m;

function chunkTitle(text: string, uri?: string): string {
  const match = TITLE_RE.exec(text);
  if (match?.[1]) return match[1].trim();
  const name = (uri ?? "").split("/").pop() ?? "";
  return name.replace(/\.md$/i, "") || "Documento da loja";
}

/** Cria a ferramenta `buscar_faq` ligada a uma KB real. */
export function createBuscarFaq(
  client: BedrockAgentRuntimeClient,
  kbId: string,
): BuscarFaq {
  return async (pergunta: string): Promise<FaqResult> => {
    const res = await client.send(
      new RetrieveCommand({
        knowledgeBaseId: kbId,
        retrievalQuery: { text: pergunta },
      }),
    );
    const trechos: FaqChunk[] = [];
    for (const r of res.retrievalResults ?? []) {
      const score = r.score ?? 0;
      if (score < FAQ_MIN_SCORE) continue;
      const text = (r.content?.text ?? "").replace(/\s+/g, " ").trim();
      if (!text) continue;
      trechos.push({
        title: chunkTitle(text, r.location?.s3Location?.uri),
        text,
        score: Math.round(score * 1e6) / 1e6,
      });
      if (trechos.length >= FAQ_MAX_RESULTS) break;
    }
    return { trechos };
  };
}

/**
 * Detecta intenção de ordenação por preço numa consulta. Retorna `"asc"`
 * ("mais barato"), `"desc"` ("mais caro") ou `null` (busca por relevância).
 */
export function detectPriceOrder(consulta: string): "asc" | "desc" | null {
  const q = (consulta ?? "").toLowerCase();
  if (/barat|menor(es)?\s+pre[çc]o|pre[çc]o\s+mais\s+baix|mais\s+em\s+conta|mais\s+acess[íi]ve/.test(q)) {
    return "asc";
  }
  if (/caro|maior(es)?\s+pre[çc]o|pre[çc]o\s+mais\s+alt|top\s+de\s+linha|mais\s+premium/.test(q)) {
    return "desc";
  }
  return null;
}

/**
 * Intenção de recomendação/presente. Nesses casos não há "resposta certa"
 * única, então a ordem dos resultados pode variar de uma conversa para outra
 * (o cliente pediu recomendação "meio aleatória"), sem ferir a relevância.
 */
export function detectRecommendationIntent(consulta: string): boolean {
  const q = (consulta ?? "").toLowerCase();
  return /recomend|presente|sugest[ãa]o|ideia|dica|surpreend/.test(q);
}

/** Embaralha uma cópia do array (Fisher–Yates) para variar recomendações. */
function shuffle<T>(arr: readonly T[]): T[] {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Cria a ferramenta `buscar_produtos` reaproveitando o motor de busca. */
export function createBuscarProdutos(
  engine: SearchEngine,
  limit = 5,
): BuscarProdutos {
  return async (consulta: string): Promise<ProdutosResult> => {
    const order = detectPriceOrder(consulta);
    if (order) {
      // Ordenação por preço não depende de relevância: devolve o catálogo
      // inteiro ordenado (o "mais barato" real não aparece no top-5 semântico).
      return { produtos: productsByPrice(order === "asc", limit) };
    }
    const outcome = await engine.search(consulta, limit);
    const ids = outcome.results.map((r) => r.id);
    let produtos = enrichProducts(ids);
    if (detectRecommendationIntent(consulta)) {
      produtos = shuffle(produtos);
    }
    return { produtos };
  };
}
