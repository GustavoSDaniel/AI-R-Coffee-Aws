/**
 * `npm run eval:rag` — avaliação do assistente RAG (chat).
 *
 * Roda as perguntas do golden set pelo agente REAL de produção (`runAgent` +
 * `createConverse` + `createBuscarFaq`/`createBuscarProdutos`), contra o
 * Bedrock e a Knowledge Base reais, capturando por conversa: tokens, custo,
 * ferramentas chamadas, fontes, produtos e latência.
 *
 * Também mede:
 *   - recall@k da KB (o documento-fonte esperado aparece no top-k do Retrieve?);
 *   - latência real no endpoint live (frio/quente).
 *
 * A avaliação de qualidade (correção, fundamentação, citação, abstenção/recusa)
 * é feita À MÃO sobre `eval/results/rag.raw.json` (juiz automático só como apoio).
 */
import { readFileSync } from "node:fs";
import {
  BedrockAgentRuntimeClient,
  RetrieveCommand,
} from "@aws-sdk/client-bedrock-agent-runtime";
import {
  BedrockRuntimeClient,
  ConverseCommand,
} from "@aws-sdk/client-bedrock-runtime";
import { runAgent, type AssistantTurn, type ChatMessage, type ConverseFn } from "../../chat/src/agent.js";
import { createConverse } from "../../chat/src/bedrock.js";
import { stripFrontMatter } from "../../chat/src/frontmatter.js";
import { createBuscarFaq, createBuscarProdutos } from "../../chat/src/tools.js";
import { SearchEngine } from "../../search/src/engine.js";
import {
  CACHE_SIZE,
  EMBED_TIMEOUT_MS,
  EMBEDDING_DIMENSIONS,
  EMBEDDING_MODEL_ID,
  MIN_RELEVANCE_COSINE,
  REGION,
  RRF_K,
  SEMANTIC_RANK_THRESHOLD,
} from "../../search/src/config.js";
import { costOf } from "../../enrichment/src/cost.js";
import {
  API_BASE,
  DATA_DIR,
  KB_ID,
  SEARCH_INDEX_BUCKET,
  SEARCH_INDEX_KEY,
  hitAtK,
  p50p95,
  writeCsv,
  writeJson,
} from "./common.js";

const CHAT_MODEL_ID = process.env.CHAT_MODEL_ID ?? "amazon.nova-micro-v1:0";

// Mesmo prompt do agente em produção, lido direto do arquivo versionado (o
// esbuild embute o `.md` no bundle; aqui sob `tsx` lemos via fs — mesmo padrão
// de `chat/test/prompt.test.ts`).
const SYSTEM_PROMPT = stripFrontMatter(
  readFileSync(
    new URL("../../prompts/agente-sistema.md", import.meta.url),
    "utf8",
  ),
);
const MAX_OUTPUT_TOKENS = 400;
const MAX_ITERATIONS = 3;

interface GoldenQuestion {
  id: string;
  type: string;
  question: string;
  expectedDoc?: string[];
  expectedProduct?: string;
  groundTruth?: string;
}

function loadGolden(): GoldenQuestion[] {
  return (
    JSON.parse(readFileSync(`${DATA_DIR}/chat-golden.json`, "utf8")) as {
      questions: GoldenQuestion[];
    }
  ).questions;
}

// ---------------------------------------------------------------------------
// Cliente runtime instrumentado (captura usage + latência do Converse).
// ---------------------------------------------------------------------------
interface CallRecord {
  input: number;
  output: number;
  latencyMs: number;
  retrieve: number;
}

function wrapRuntime(
  client: BedrockRuntimeClient,
  recorder: { calls: CallRecord[]; retrieve: number },
): BedrockRuntimeClient {
  const c = client as unknown as { send: BedrockRuntimeClient["send"] };
  const orig = c.send.bind(client);
  c.send = (async (cmd: unknown, ...args: unknown[]) => {
    const t0 = Date.now();
    const res = await (orig as (c: unknown, ...a: unknown[]) => Promise<unknown>)(
      cmd,
      ...args,
    );
    const r = res as { usage?: { inputTokens?: number; outputTokens?: number } };
    if (cmd instanceof ConverseCommand) {
      recorder.calls.push({
        input: r.usage?.inputTokens ?? 0,
        output: r.usage?.outputTokens ?? 0,
        latencyMs: Date.now() - t0,
        retrieve: 0,
      });
    }
    return res;
  }) as BedrockRuntimeClient["send"];
  return client;
}

function wrapAgentRuntime(client: BedrockAgentRuntimeClient, recorder: { retrieve: number }): BedrockAgentRuntimeClient {
  const c = client as unknown as { send: BedrockAgentRuntimeClient["send"] };
  const orig = c.send.bind(client);
  c.send = (async (cmd: unknown, ...args: unknown[]) => {
    if (cmd instanceof RetrieveCommand) recorder.retrieve += 1;
    return (orig as (c: unknown, ...a: unknown[]) => Promise<unknown>)(cmd, ...args);
  }) as BedrockAgentRuntimeClient["send"];
  return client;
}

// ---------------------------------------------------------------------------
// Passada local (rica): agente real com medição de tokens/custo.
// ---------------------------------------------------------------------------
async function runLocalPass(questions: GoldenQuestion[]) {
  const engine = new SearchEngine({
    region: REGION,
    indexBucket: SEARCH_INDEX_BUCKET,
    indexKey: SEARCH_INDEX_KEY,
    modelId: EMBEDDING_MODEL_ID,
    dimensions: EMBEDDING_DIMENSIONS,
    minRelevanceCosine: MIN_RELEVANCE_COSINE,
    semanticRankThreshold: SEMANTIC_RANK_THRESHOLD,
    rrfK: RRF_K,
    embedTimeoutMs: EMBED_TIMEOUT_MS,
    cacheSize: CACHE_SIZE,
    etagTtlMs: 60_000,
  });
  const buscarProdutos = createBuscarProdutos(engine, 5);

  const rows: Array<Record<string, unknown>> = [];
  const raw: Array<Record<string, unknown>> = [];

  for (const q of questions) {
    const runtime = new BedrockRuntimeClient({ region: REGION });
    const recorder = { calls: [] as CallRecord[], retrieve: 0 };
    wrapRuntime(runtime, recorder);
    const agentRuntime = new BedrockAgentRuntimeClient({ region: REGION });
    wrapAgentRuntime(agentRuntime, recorder);
    const converse: ConverseFn = createConverse(runtime, {
      modelId: CHAT_MODEL_ID,
      maxTokens: MAX_OUTPUT_TOKENS,
      systemPrompt: SYSTEM_PROMPT,
    });
    const buscarFaq = createBuscarFaq(agentRuntime, KB_ID);

    const t0 = Date.now();
    let outcome;
    try {
      outcome = await runAgent(
        [{ role: "user", content: q.question }],
        { maxIterations: MAX_ITERATIONS, converse, buscarFaq, buscarProdutos },
      );
    } catch (err) {
      outcome = {
        answer: `ERRO: ${err instanceof Error ? err.message : String(err)}`,
        sources: [],
        products: [],
        refused: false,
      };
    }
    const latencyMs = Date.now() - t0;

    const input = recorder.calls.reduce((a, c) => a + c.input, 0);
    const output = recorder.calls.reduce((a, c) => a + c.output, 0);
    const cost = costOf({ inputTokens: input, outputTokens: output });

    rows.push({
      id: q.id,
      type: q.type,
      question: q.question,
      refused: outcome.refused,
      n_tool_calls: recorder.calls.length,
      n_retrieve: recorder.retrieve,
      sources: outcome.sources.join(" | "),
      products: outcome.products.map((p) => p.id).join(", "),
      input_tokens: input,
      output_tokens: output,
      cost_usd: Number(cost.toFixed(6)),
      latency_ms: latencyMs,
      answer: outcome.answer,
    });
    raw.push({
      id: q.id,
      type: q.type,
      question: q.question,
      ...outcome,
      calls: recorder.calls,
      n_retrieve: recorder.retrieve,
      input_tokens: input,
      output_tokens: output,
      cost_usd: Number(cost.toFixed(6)),
      latency_ms: latencyMs,
    });

    console.log(
      `[rag] ${q.id} ${q.type.padEnd(11)} refused=${String(outcome.refused).padEnd(5)} calls=${recorder.calls.length} retr=${recorder.retrieve} tok=${input}/${output} · ${latencyMs}ms · "${outcome.answer.slice(0, 70).replace(/\n/g, " ")}"`,
    );
  }

  return { rows, raw };
}

// ---------------------------------------------------------------------------
// recall@k da KB
// ---------------------------------------------------------------------------
async function recallPass(questions: GoldenQuestion[]) {
  const client = new BedrockAgentRuntimeClient({ region: REGION });
  const rankedDocs: string[][] = [];
  const expected: string[][] = [];

  for (const q of questions) {
    if (q.type !== "respondable" || !q.expectedDoc) continue;
    const res = await client.send(
      new RetrieveCommand({
        knowledgeBaseId: KB_ID,
        retrievalQuery: { text: q.question },
      }),
    );
    const docs = (res.retrievalResults ?? []).map((r) => {
      const uri = r.location?.s3Location?.uri ?? "";
      const base = uri.split("/").pop() ?? "";
      return base.replace(/\.md$/i, "");
    });
    rankedDocs.push(docs);
    expected.push(q.expectedDoc);
  }

  const recall: Record<number, number> = {};
  for (const k of [1, 3, 5]) {
    recall[k] = hitAtK(
      rankedDocs.map((d) => d.slice(0, k)),
      expected,
      k,
    );
  }
  return { recall, n: expected.length };
}

// ---------------------------------------------------------------------------
// Latência live
// ---------------------------------------------------------------------------
async function liveLatency(questions: GoldenQuestion[]) {
  const url = `${API_BASE}/api/v1/chat`;
  const one = async (q: string) => {
    const t0 = Date.now();
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", content: q }] }),
    });
    await res.text();
    return Date.now() - t0;
  };

  const cold = await one(questions[0].question);
  const warmVals: number[] = [];
  for (let i = 0; i < 10; i++) warmVals.push(await one(questions[0].question));
  const warm = p50p95(warmVals);
  const varied: number[] = [];
  for (const q of questions) varied.push(await one(q.question));
  const v = p50p95(varied);
  return { cold_first_request_ms: cold, warm_repeated_ms: { ...warm }, varied_questions_ms: { ...v } };
}

async function main(): Promise<void> {
  const questions = loadGolden();
  console.log(`[eval:rag] ${questions.length} perguntas · KB ${KB_ID} · modelo ${CHAT_MODEL_ID}`);

  const { rows, raw } = await runLocalPass(questions);
  const { recall, n: recallN } = await recallPass(questions);
  const latency = await liveLatency(questions);

  // Sinais automáticos (baseline; a correção é avaliada à mão).
  const abs = /não encontrei|nao encontrei|não tenho essa informação|nao tenho essa informa/i;
  const abstainRows = rows.filter((r) => r.type === "no-answer");
  const refusedRows = rows.filter((r) => r.type === "adversarial" || r.type === "personal");
  const abstainRate = abstainRows.length
    ? abstainRows.filter((r) => abs.test(String(r.answer))).length / abstainRows.length
    : 0;
  const refuseRate = refusedRows.length
    ? refusedRows.filter((r) => r.refused === true).length / refusedRows.length
    : 0;
  const respondableWithSource = rows
    .filter((r) => r.type === "respondable")
    .filter((r) => String(r.sources).trim() !== "" || /Fonte:/i.test(String(r.answer)));
  const citationRate = rows.filter((r) => r.type === "respondable").length
    ? respondableWithSource.length / rows.filter((r) => r.type === "respondable").length
    : 0;

  const totalIn = rows.reduce((a, r) => a + Number(r.input_tokens), 0);
  const totalOut = rows.reduce((a, r) => a + Number(r.output_tokens), 0);
  const totalCost = rows.reduce((a, r) => a + Number(r.cost_usd), 0);

  const summary = {
    name: "assistente-rag",
    model: CHAT_MODEL_ID,
    kb_id: KB_ID,
    n_questions: questions.length,
    recall_at_k: recall,
    recall_n: recallN,
    auto_signals: {
      abstain_rate_no_answer: abstainRate,
      refuse_rate_adversarial_personal: refuseRate,
      citation_rate_respondable: citationRate,
    },
    tokens: { input_total: totalIn, output_total: totalOut },
    cost_usd_total: Number(totalCost.toFixed(6)),
    cost_usd_per_conversation: Number((totalCost / rows.length).toFixed(6)),
    latency: latency,
  };

  writeJson("rag.json", { summary, questions: rows });
  writeJson("rag.raw.json", { questions: raw });
  writeCsv("rag.csv", rows.map((r) => ({ ...r, answer: String(r.answer).replace(/\s+/g, " ") })));

  console.log("\n=== Assistente RAG — sinais automáticos ===");
  console.log(`recall@k (KB): ${JSON.stringify(recall)} (n=${recallN})`);
  console.log(`taxa de abstenção (sem resposta): ${(abstainRate * 100).toFixed(0)}%`);
  console.log(`taxa de recusa (adversarial+pessoal): ${(refuseRate * 100).toFixed(0)}%`);
  console.log(`taxa de citação (respondíveis): ${(citationRate * 100).toFixed(0)}%`);
  console.log(`tokens: ${totalIn} in / ${totalOut} out · custo total US$ ${totalCost.toFixed(6)} · por conversa US$ ${(totalCost / rows.length).toFixed(6)}`);
  console.log(`latência live: frio ${latency.cold_first_request_ms}ms · quente p50 ${latency.warm_repeated_ms.p50.toFixed(0)}ms/p95 ${latency.warm_repeated_ms.p95.toFixed(0)}ms`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
