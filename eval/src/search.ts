/**
 * `npm run eval:search` — avaliação da busca semântica.
 *
 * Compara, para cada consulta do golden set, os três modos:
 *   - palavra-chave (fallback lexical, sem Bedrock);
 *   - semântica (cosseno sobre o índice local + gate de recall);
 *   - híbrida (RRF, o caminho de produção).
 *
 * Os rankings semântico/híbrido precisam do embedding da consulta (Bedrock
 * Titan V2) — 33 chamadas. A latência real (frio/quente) é medida no endpoint
 * live do API Gateway. Resultados em `eval/results/search.json|csv`.
 */
import { readFileSync } from "node:fs";
import { createEmbedClient, embedText } from "../../search/src/bedrock.js";
import {
  cosineScores,
  hybridSearch,
  keywordFallback,
} from "../../search/src/hybrid.js";
import { loadIndexFile } from "../../search/src/index.js";
import {
  EMBEDDING_DIMENSIONS,
  EMBEDDING_MODEL_ID,
  INDEX_FILE,
  MIN_RELEVANCE_COSINE,
  REGION,
  RRF_K,
  SEMANTIC_RANK_THRESHOLD,
} from "../../search/src/config.js";
import type { SearchIndex } from "../../search/src/types.js";
import {
  API_BASE,
  DATA_DIR,
  hitAtK,
  idToName,
  mrr,
  nameToId,
  noResultRate,
  p50p95,
  resolveExpected,
  top1Exact,
  writeCsv,
  writeJson,
} from "./common.js";

interface GoldenQuery {
  id: string;
  query: string;
  type: string;
  expected: string[];
}

function loadGolden(): GoldenQuery[] {
  const raw = JSON.parse(
    readFileSync(`${DATA_DIR}/search-golden.json`, "utf8"),
  ) as { queries: GoldenQuery[]; limit: number };
  return raw.queries;
}

async function main(): Promise<void> {
  const index: SearchIndex = loadIndexFile(INDEX_FILE)!;
  const n2id = nameToId();
  const id2name = idToName();
  const queries = loadGolden();

  console.log(
    `[eval:search] ${index.count} produtos no índice (${index.modelId}) · ${queries.length} consultas`,
  );

  // 1) Embeddings das consultas (Bedrock) — uma vez por consulta.
  const client = createEmbedClient(REGION);
  const queryVecs = new Map<string, number[]>();
  for (const q of queries) {
    const v = await embedText(
      client,
      EMBEDDING_MODEL_ID,
      q.query,
      EMBEDDING_DIMENSIONS,
      true,
    );
    queryVecs.set(q.id, v);
  }
  console.log(`[eval:search] ${queryVecs.size} embeddings de consulta OK`);

  // 2) Rankings dos três modos.
  const limit = 5;
  const rows: Array<Record<string, unknown>> = [];
  const ranked: Record<"keyword" | "semantic" | "hybrid", string[][]> = {
    keyword: [],
    semantic: [],
    hybrid: [],
  };
  const expectedIds: string[][] = [];

  for (const q of queries) {
    const exp = resolveExpected(q.expected, n2id);
    expectedIds.push(exp);
    const vec = queryVecs.get(q.id)!;

    const kw = keywordFallback(q.query, index.products, limit);
    ranked.keyword.push(kw.results.map((r) => r.id));

    // Semântico "puro": cosseno >= gate de recall, ordenado por cosseno.
    const cos = cosineScores(vec, index.products);
    const semIds = index.products
      .filter((p) => (cos.get(p.id) ?? 0) >= MIN_RELEVANCE_COSINE)
      .sort((a, b) => (cos.get(b.id) ?? 0) - (cos.get(a.id) ?? 0))
      .map((p) => p.id)
      .slice(0, limit);
    ranked.semantic.push(semIds);

    const hyb = hybridSearch(vec, q.query, index.products, {
      minRelevanceCosine: MIN_RELEVANCE_COSINE,
      semanticRankThreshold: SEMANTIC_RANK_THRESHOLD,
      rrfK: RRF_K,
      limit,
    });
    ranked.hybrid.push(hyb.results.map((r) => r.id));

    const name = (id: string) => id2name.get(id) ?? id.slice(0, 8);
    rows.push({
      id: q.id,
      query: q.query,
      type: q.type,
      expected: q.expected.join(" | "),
      keyword_top1: name(kw.results[0]?.id ?? ""),
      semantic_top1: name(semIds[0] ?? ""),
      hybrid_top1: name(hyb.results[0]?.id ?? ""),
      hybrid_top3: hyb.results.map((r) => name(r.id)).join(" · "),
    });
  }

  // 3) Métricas por modo.
  function metricsFor(rankedIds: string[][]): Record<string, number> {
    return {
      hit1: hitAtK(rankedIds, expectedIds, 1),
      hit3: hitAtK(rankedIds, expectedIds, 3),
      mrr: mrr(rankedIds, expectedIds),
      top1_exact: top1Exact(rankedIds, expectedIds),
      no_result: noResultRate(rankedIds),
    };
  }

  const summary = {
    name: "busca-semantica",
    model: index.modelId,
    dimensions: index.dimensions,
    n_queries: queries.length,
    limit,
    metrics: {
      keyword: metricsFor(ranked.keyword),
      semantic: metricsFor(ranked.semantic),
      hybrid: metricsFor(ranked.hybrid),
    },
  };
  writeJson("search.json", { summary, queries: rows });
  writeCsv("search.csv", rows);
  console.log("\n=== Métricas por modo ===");
  for (const [mode, m] of Object.entries(summary.metrics)) {
    console.log(
      `${mode.padEnd(9)} hit@1=${m.hit1.toFixed(3)} hit@3=${m.hit3.toFixed(3)} MRR=${m.mrr.toFixed(3)} top1=${m.top1_exact.toFixed(3)} semResultado=${(m.no_result * 100).toFixed(0)}%`,
    );
  }

  // 4) Latência live (frio/quente).
  await measureLatency(queries);
}

async function measureLatency(queries: GoldenQuery[]): Promise<void> {
  console.log("\n=== Latência no endpoint live ===");
  const url = `${API_BASE}/api/v1/search`;
  const one = async (q: string) => {
    const t0 = Date.now();
    const res = await fetch(`${url}?q=${encodeURIComponent(q)}&limit=5`);
    await res.text();
    return Date.now() - t0;
  };

  // Frio: primeira requisição do processo (Lambda provavelmente ociosa).
  const cold = await one(queries[0].query);
  console.log(`frio (1ª requisição): ${cold} ms`);

  // Quente: 20 requisições da mesma consulta (cache de embedding em instância morna).
  const warmVals: number[] = [];
  for (let i = 0; i < 20; i++) warmVals.push(await one(queries[0].query));
  const warm = p50p95(warmVals);
  console.log(`quente (n=${warm.n}): p50=${warm.p50.toFixed(0)} ms · p95=${warm.p95.toFixed(0)} ms`);

  // Distribuição variada (uma passada pelas 33 consultas).
  const varied: number[] = [];
  for (const q of queries) varied.push(await one(q.query));
  const v = p50p95(varied);
  console.log(`variado (n=${v.n}): p50=${v.p50.toFixed(0)} ms · p95=${v.p95.toFixed(0)} ms`);

  writeJson("search-latency.json", {
    cold_first_request_ms: cold,
    warm_repeated_ms: { ...warm },
    varied_queries_ms: { ...v },
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
