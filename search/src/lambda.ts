/**
 * Lambda de busca semântica — rota `GET /api/v1/search?q=&limit=`.
 *
 * A orquestração (índice no S3 com ETag, embedding com timeout + LRU, busca
 * híbrida com fallback lexical) vive em `engine.ts`, compartilhada com o
 * assistente de chat. Aqui fica só a validação de entrada, o mapeamento de
 * erros e o log — que nunca registra o texto da consulta (só tamanho, hash,
 * modo e latência).
 */
import { createHash } from "node:crypto";
import { SearchEngine } from "./engine.js";
import { validateLimit, validateQuery } from "./validate.js";

const REGION = process.env.AWS_REGION ?? "us-east-1";
const INDEX_BUCKET = process.env.SEARCH_INDEX_BUCKET ?? "";
const INDEX_KEY = process.env.SEARCH_INDEX_KEY ?? "embeddings.v1.json";
const MODEL_ID = process.env.EMBEDDING_MODEL_ID ?? "amazon.titan-embed-text-v2:0";
const DIMENSIONS = Number(process.env.EMBEDDING_DIMENSIONS ?? 1024);
const MIN_COS = Number(process.env.MIN_RELEVANCE_COSINE ?? 0.16);
const SEMANTIC_RANK = Number(process.env.SEMANTIC_RANK_THRESHOLD ?? 0.25);
const EMBED_TIMEOUT = Number(process.env.EMBED_TIMEOUT_MS ?? 2000);
const CACHE_SIZE = Number(process.env.SEARCH_CACHE_SIZE ?? 100);
const ETAG_TTL = Number(process.env.SEARCH_ETAG_TTL_MS ?? 30000);
const RRF_K = Number(process.env.RRF_K ?? 60);

const engine = new SearchEngine({
  region: REGION,
  indexBucket: INDEX_BUCKET,
  indexKey: INDEX_KEY,
  modelId: MODEL_ID,
  dimensions: DIMENSIONS,
  minRelevanceCosine: MIN_COS,
  semanticRankThreshold: SEMANTIC_RANK,
  rrfK: RRF_K,
  embedTimeoutMs: EMBED_TIMEOUT,
  cacheSize: CACHE_SIZE,
  etagTtlMs: ETAG_TTL,
});

function queryHash(q: string): string {
  return createHash("sha256").update(q).digest("hex").slice(0, 12);
}

function json(statusCode: number, body: unknown) {
  return {
    statusCode,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

type HandlerEvent = {
  queryStringParameters?: Record<string, string | undefined>;
};

export async function handler(event: HandlerEvent): Promise<unknown> {
  const started = Date.now();
  const qs = event.queryStringParameters ?? {};

  const q = validateQuery(qs.q);
  if (!q.ok) return json(400, { message: q.message });
  const limit = validateLimit(qs.limit);
  if (!limit.ok) return json(400, { message: limit.message });

  let outcome;
  try {
    outcome = await engine.search(q.value, limit.value);
  } catch (err) {
    // Não engole o erro: registra e re-lança para a métrica `Errors` da Lambda
    // disparar o alarme `ai-r-coffee-search-errors` (o HTTP API devolve 502).
    console.error(
      JSON.stringify({
        qHash: queryHash(q.value),
        latencyMs: Date.now() - started,
        error: err instanceof Error ? err.message : String(err),
      }),
    );
    throw err;
  }

  const latencyMs = Date.now() - started;
  // Sem o texto da consulta: apenas tamanho, hash, modo e latência.
  console.log(
    JSON.stringify({
      qLen: q.value.length,
      qHash: queryHash(q.value),
      mode: outcome.mode,
      latencyMs,
      limit: limit.value,
      count: outcome.results.length,
    }),
  );

  return json(200, { results: outcome.results, mode: outcome.mode });
}
