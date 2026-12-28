/**
 * Wrapper fino do Bedrock `Converse` (SDK v3) para o laço do agente.
 *
 * `agent.ts` trabalha com uma representação própria de mensagem
 * (`ChatMessage`/`ContentBlock`); aqui fazemos o mapeamento 1:1 para o SDK e
 * de volta. O prompt do sistema, o modelo e as ferramentas ficam fechados na
 * closure, então o laço não precisa conhecer detalhes do Bedrock.
 *
 * Nota: os tipos `ContentBlock`/`ToolResultContentBlock` do SDK são uniões
 * discriminadas com membro `$unknown`, então o mapeamento usa `unknown` e um
 * `as` no limite (fronteira SDK ↔ código próprio), sem perder a segurança dos
 * tipos internos.
 */
import {
  BedrockRuntimeClient,
  ConverseCommand,
  type ConverseRequest,
  type Message,
  type Tool,
  type ToolConfiguration,
} from "@aws-sdk/client-bedrock-runtime";
import type { AssistantTurn, ChatMessage, ConverseFn, ToolUse } from "./agent.js";

const TOOL_SPECS: Tool[] = [
  {
    toolSpec: {
      name: "buscar_faq",
      description:
        "Busca na base de conhecimento da loja (FAQ) trechos sobre compra, pagamento, entrega, trocas, preparo e cuidados com café. Use SOMENTE para perguntas de política e orientação — nunca para localizar um produto, categoria ou preço (isso é `buscar_produtos`).",
      inputSchema: {
        json: {
          type: "object",
          properties: {
            pergunta: {
              type: "string",
              description: "A pergunta do cliente, em português.",
            },
          },
          required: ["pergunta"],
        },
      },
    },
  },
  {
    toolSpec: {
      name: "buscar_produtos",
      description:
        "Busca produtos do catálogo (café, acessórios e brindes). Retorna id, nome, preço, disponibilidade e atributos. Use para encontrar/recomendar produtos; preço e estoque vêm SOMENTE daqui. Para perguntas de ordenação por preço, passe a consulta como 'mais baratos' ou 'mais caros'.",
      inputSchema: {
        json: {
          type: "object",
          properties: {
            consulta: {
              type: "string",
              description:
                "O que o cliente procura (ex.: 'presente para quem ama café', 'moedor manual').",
            },
          },
          required: ["consulta"],
        },
      },
    },
  },
];

const TOOL_CONFIG: ToolConfiguration = { tools: TOOL_SPECS };

export interface ConverseOptions {
  modelId: string;
  maxTokens: number;
  systemPrompt: string;
  guardrailId?: string;
  guardrailVersion?: string;
}

/** Mapeia o `ContentBlock` do agente para o bloco do SDK. */
function toSdkMessage(m: ChatMessage): Message {
  const content = m.content.map((b) => {
    if (b.toolUse) {
      return {
        toolUse: {
          toolUseId: b.toolUse.toolUseId,
          name: b.toolUse.name,
          input: b.toolUse.input,
        },
      };
    }
    if (b.toolResult) {
      const tc = (b.toolResult.content ?? []).map((c) =>
        c.json !== undefined ? { json: c.json } : { text: c.text ?? "" },
      );
      return {
        toolResult: {
          toolUseId: b.toolResult.toolUseId,
          content: tc,
          status: b.toolResult.status,
        },
      };
    }
    return { text: b.text ?? "" };
  });
  return { role: m.role, content } as unknown as Message;
}

/** Extrai texto e tool uses da resposta do modelo (tipagem tolerante ao SDK). */
function fromSdkResponse(res: {
  output?: { message?: Message };
  stopReason?: string;
}): AssistantTurn {
  const blocks: unknown[] = res.output?.message?.content ?? [];
  let text = "";
  const toolUses: ToolUse[] = [];
  for (const raw of blocks) {
    const b = raw as { text?: unknown; toolUse?: unknown };
    if (typeof b.text === "string") {
      text += (text ? "\n" : "") + b.text;
    }
    if (b.toolUse && typeof b.toolUse === "object") {
      const tu = b.toolUse as {
        toolUseId?: unknown;
        name?: unknown;
        input?: unknown;
      };
      toolUses.push({
        toolUseId: String(tu.toolUseId ?? ""),
        name: String(tu.name ?? ""),
        input: (tu.input ?? {}) as Record<string, unknown>,
      });
    }
  }
  return { text: text.trim(), toolUses, stopReason: res.stopReason ?? "" };
}

/** Cria a função `converse` ligada a um cliente real do Bedrock. */
export function createConverse(
  client: BedrockRuntimeClient,
  options: ConverseOptions,
): ConverseFn {
  const { modelId, maxTokens, systemPrompt, guardrailId, guardrailVersion } = options;
  return async (messages: ChatMessage[]): Promise<AssistantTurn> => {
    const request: ConverseRequest = {
      modelId,
      system: [{ text: systemPrompt }],
      messages: messages.map(toSdkMessage),
      inferenceConfig: { maxTokens, temperature: 0.2 },
      toolConfig: TOOL_CONFIG,
    };
    if (guardrailId && guardrailVersion) {
      request.guardrailConfig = {
        guardrailIdentifier: guardrailId,
        guardrailVersion,
        trace: "enabled",
      };
    }
    const res = await client.send(new ConverseCommand(request));
    return fromSdkResponse(
      res as { output?: { message?: Message }; stopReason?: string },
    );
  };
}
