/**
 * Lambda do assistente de chat — rota `POST /api/v1/chat`.
 *
 * Servidor SEM estado: o cliente envia as últimas mensagens (máx. 6); nada é
 * persistido. Liga o Bedrock `Converse` (com tool use) às duas ferramentas
 * (`buscar_faq` via Retrieve e `buscar_produtos` reaproveitando o `SearchEngine`
 * do P4). Loga apenas tamanho/hash/modo/latência — nunca o texto das mensagens.
 */
import { createHash } from "node:crypto";
import { BedrockRuntimeClient } from "@aws-sdk/client-bedrock-runtime";
import { BedrockAgentRuntimeClient } from "@aws-sdk/client-bedrock-agent-runtime";
import { runAgent } from "./agent.js";
import { createConverse } from "./bedrock.js";
import { SYSTEM_PROMPT } from "./prompt.js";
import {
  CHAT_ENABLED,
  CHAT_MODEL_ID,
  EMBEDDING_DIMENSIONS,
  EMBEDDING_MODEL_ID,
  EMBED_TIMEOUT_MS,
  GUARDRAIL_ID,
  GUARDRAIL_VERSION,
  KB_ID,
  MAX_ITERATIONS,
  MAX_OUTPUT_TOKENS,
  MIN_RELEVANCE_COSINE,
  PRODUCT_MAX_RESULTS,
  REGION,
  RRF_K,
  SEARCH_INDEX_BUCKET,
  SEARCH_INDEX_KEY,
  SEMANTIC_RANK_THRESHOLD,
} from "./config.js";
import { createBuscarFaq, createBuscarProdutos, type BuscarFaq, type BuscarProdutos } from "./tools.js";
import { validateChatInput } from "./validate.js";
import { stripSourceClause } from "./parse.js";
import { SearchEngine } from "../../search/src/engine.js";

const bedrock = new BedrockRuntimeClient({ region: REGION });
const agentRuntime = new BedrockAgentRuntimeClient({ region: REGION });

const engine = SEARCH_INDEX_BUCKET
  ? new SearchEngine({
      region: REGION,
      indexBucket: SEARCH_INDEX_BUCKET,
      indexKey: SEARCH_INDEX_KEY,
      modelId: EMBEDDING_MODEL_ID,
      dimensions: EMBEDDING_DIMENSIONS,
      minRelevanceCosine: MIN_RELEVANCE_COSINE,
      semanticRankThreshold: SEMANTIC_RANK_THRESHOLD,
      rrfK: RRF_K,
      embedTimeoutMs: EMBED_TIMEOUT_MS,
      cacheSize: 100,
      etagTtlMs: 30000,
    })
  : null;

const converse = createConverse(bedrock, {
  modelId: CHAT_MODEL_ID,
  maxTokens: MAX_OUTPUT_TOKENS,
  systemPrompt: SYSTEM_PROMPT,
  guardrailId: GUARDRAIL_ID || undefined,
  guardrailVersion: GUARDRAIL_VERSION || undefined,
});

const baseFaq = KB_ID ? createBuscarFaq(agentRuntime, KB_ID) : null;
const baseProdutos = engine
  ? createBuscarProdutos(engine, PRODUCT_MAX_RESULTS)
  : null;

function hash(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 12);
}

function json(statusCode: number, body: unknown) {
  return {
    statusCode,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

type HandlerEvent = {
  body?: string;
  isBase64Encoded?: boolean;
};

function parseBody(event: HandlerEvent): unknown {
  if (!event.body) return null;
  const raw = event.isBase64Encoded
    ? Buffer.from(event.body, "base64").toString("utf8")
    : event.body;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

// O modelo às vezes anexa ao texto uma cláusula final "Fonte: <título>". As
// fontes/citações não são mais exibidas ao usuário, então `stripSourceClause`
// descarta qualquer menção a "Fonte:" da resposta visível (a origem real fica
// apenas nos logs, via contagem de `sources`).

export async function handler(event: HandlerEvent): Promise<unknown> {
  const started = Date.now();

  if (!CHAT_ENABLED) {
    return json(503, { message: "Assistente temporariamente desativado." });
  }

  const input = validateChatInput(parseBody(event));
  if (!input.ok) return json(400, { message: input.error });

  const lastUser = input.messages[input.messages.length - 1].content;
  let toolCalls = 0;
  const buscarFaq: BuscarFaq = async (p) => {
    toolCalls++;
    return baseFaq ? baseFaq(p) : { trechos: [] };
  };
  const buscarProdutos: BuscarProdutos = async (c) => {
    toolCalls++;
    return baseProdutos ? baseProdutos(c) : { produtos: [] };
  };

  try {
    const outcome = await runAgent(input.messages, {
      maxIterations: MAX_ITERATIONS,
      converse,
      buscarFaq,
      buscarProdutos,
    });

    const latencyMs = Date.now() - started;
    console.log(
      JSON.stringify({
        qLen: lastUser.length,
        qHash: hash(lastUser),
        msgCount: input.messages.length,
        toolCalls,
        refused: outcome.refused,
        sources: outcome.sources.length,
        products: outcome.products.length,
        latencyMs,
      }),
    );

    return json(200, {
      answer: stripSourceClause(outcome.answer),
      products: outcome.products.map((p) => ({
        id: p.id,
        name: p.name,
        price: p.price,
        currency: p.currency,
        image: p.image,
      })),
      refused: outcome.refused,
    });
  } catch (err) {
    const latencyMs = Date.now() - started;
    const msg = err instanceof Error ? err.message : String(err);
    // Não engole o erro: registra e re-lança para a métrica `Errors` da Lambda
    // disparar o alarme `ai-r-coffee-chat-errors` (o HTTP API devolve 502).
    console.error(
      JSON.stringify({ qHash: hash(lastUser), latencyMs, error: msg.slice(0, 200) }),
    );
    throw err;
  }
}
