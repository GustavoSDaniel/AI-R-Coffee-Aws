/**
 * Laço do agente (tool use) sobre o Bedrock `Converse`.
 *
 * Abstrai a chamada ao Bedrock numa função `converse` e as ferramentas em
 * `buscarFaq`/`buscarProdutos`, para os testes injetarem fakes sem rede. O
 * formato de mensagem é uma representação própria que `bedrock.ts` mapeia para
 * o SDK.
 */

import { extractFinalAnswer, stripFabricatedSources } from "./parse.js";
import type { BuscarFaq, BuscarProdutos } from "./tools.js";
import type { ProductInfo } from "./catalog.js";

export type Role = "user" | "assistant";

export interface ToolUse {
  toolUseId: string;
  name: string;
  input: Record<string, unknown>;
}

export interface ContentBlock {
  text?: string;
  toolUse?: ToolUse;
  toolResult?: {
    toolUseId: string;
    content: Array<{ text?: string; json?: unknown }>;
    status: "success" | "error";
  };
}

export interface ChatMessage {
  role: Role;
  content: ContentBlock[];
}

export interface HistoryMessage {
  role: Role;
  content: string;
}

export interface AssistantTurn {
  text: string;
  toolUses: ToolUse[];
  stopReason: string;
}

export type ConverseFn = (messages: ChatMessage[]) => Promise<AssistantTurn>;

export interface AgentOptions {
  maxIterations: number;
  converse: ConverseFn;
  buscarFaq: BuscarFaq;
  buscarProdutos: BuscarProdutos;
}

export interface AgentOutcome {
  answer: string;
  sources: string[];
  products: ProductInfo[];
  refused: boolean;
}

const SAFETY_FALLBACK =
  "Não posso responder a isso. Posso ajudar com dúvidas sobre a loja e o catálogo da AI/R Coffee.";

/**
 * Títulos/arquivos reais da base (`rag-docs/`), usados como referência para
 * validar a citação "Fonte: <X>" do modelo. A comparação é normalizada (caixa
 * baixa, sem acentos), então tanto o slug do arquivo quanto o título humano
 * (frontmatter) são reconhecidos.
 */
const KNOWN_SOURCE_TITLES = [
  "sobre-a-loja",
  "compras-e-pagamento",
  "trocas-e-devolucoes",
  "guia-de-cafes-e-preparo",
  "catalogo-e-categorias",
];

/**
 * Títulos válidos para citação: os realmente recuperados pelas ferramentas
 * (`sources`), os nomes dos produtos (`products`) e os arquivos conhecidos da
 * base. Em recusa, devolve vazio (remove toda citação).
 */
function validCitationTitles(
  sources: Set<string>,
  products: Map<string, ProductInfo>,
  refused: boolean,
): string[] {
  if (refused) return [];
  const titles = [...sources, ...KNOWN_SOURCE_TITLES];
  for (const p of products.values()) titles.push(p.name);
  return titles;
}

export async function runAgent(
  history: HistoryMessage[],
  options: AgentOptions,
): Promise<AgentOutcome> {
  const messages: ChatMessage[] = history.map((m) => ({
    role: m.role,
    content: [{ text: m.content }],
  }));

  const sources = new Set<string>();
  const products = new Map<string, ProductInfo>();
  let lastText = "";

  for (let i = 0; i < options.maxIterations; i++) {
    const turn = await options.converse(messages);
    lastText = turn.text;

    const assistantContent: ContentBlock[] = [];
    if (turn.text) assistantContent.push({ text: turn.text });
    for (const tu of turn.toolUses) assistantContent.push({ toolUse: tu });
    messages.push({ role: "assistant", content: assistantContent });

    // Intervenção de guardrail/filtro: resposta segura, sem as ferramentas.
    if (
      turn.stopReason === "guardrail_intervened" ||
      turn.stopReason === "content_filtered"
    ) {
      return {
        answer: SAFETY_FALLBACK,
        sources: [...sources],
        products: [...products.values()],
        refused: true,
      };
    }

    // Ainda há iteração disponível e o modelo pediu ferramentas → executa.
    if (turn.toolUses.length > 0 && i < options.maxIterations - 1) {
      const results: ContentBlock[] = [];
      for (const tu of turn.toolUses) {
        results.push(await executeTool(tu, options, sources, products));
      }
      messages.push({ role: "user", content: results });
      continue;
    }

    const { answer, refused } = extractFinalAnswer(turn.text);
    const cleaned = stripFabricatedSources(
      answer,
      validCitationTitles(sources, products, refused),
    );
    return {
      answer: cleaned || SAFETY_FALLBACK,
      sources: [...sources],
      products: [...products.values()],
      refused,
    };
  }

  // Esgotou o laço sem resposta final: usa o último texto (ou fallback).
  const { answer, refused } = extractFinalAnswer(lastText);
  const cleaned = stripFabricatedSources(
    answer,
    validCitationTitles(sources, products, refused),
  );
  return {
    answer: cleaned || SAFETY_FALLBACK,
    sources: [...sources],
    products: [...products.values()],
    refused,
  };
}

async function executeTool(
  tu: ToolUse,
  options: AgentOptions,
  sources: Set<string>,
  products: Map<string, ProductInfo>,
): Promise<ContentBlock> {
  try {
    if (tu.name === "buscar_faq") {
      const result = await options.buscarFaq(String(tu.input?.pergunta ?? ""));
      for (const c of result.trechos) sources.add(c.title);
      return {
        toolResult: {
          toolUseId: tu.toolUseId,
          content: [{ json: result }],
          status: "success",
        },
      };
    }
    if (tu.name === "buscar_produtos") {
      const result = await options.buscarProdutos(
        String(tu.input?.consulta ?? ""),
      );
      for (const p of result.produtos) {
        products.set(p.id, p);
      }
      return {
        toolResult: {
          toolUseId: tu.toolUseId,
          content: [{ json: result }],
          status: "success",
        },
      };
    }
    return {
      toolResult: {
        toolUseId: tu.toolUseId,
        content: [{ text: "Ferramenta desconhecida." }],
        status: "success",
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      toolResult: {
        toolUseId: tu.toolUseId,
        content: [{ text: `Erro ao executar a ferramenta: ${msg}` }],
        status: "error",
      },
    };
  }
}
