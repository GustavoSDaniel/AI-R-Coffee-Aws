/**
 * CLI do enriquecimento.
 *
 *   npm run enrich:dry    → 3 produtos, gera docs/desafio2/enriquecimento-revisao.md (sem gravar)
 *   npm run enrich:apply  → catálogo inteiro, grava data/enriched/<id>.json + DynamoDB
 *
 * Credenciais: usa a cadeia default do SDK (AWS_PROFILE=aluno / SSO).
 */
import { writeFileSync } from "node:fs";
import { createClient } from "./bedrock.js";
import { loadProducts } from "./catalog.js";
import { CHAT_MODEL_ID, REGION, REVIEW_FILE } from "./config.js";
import { costOf, estimateTokens, formatUsd, type TokenUsage } from "./cost.js";
import { enrichOne, type EnrichOutcome } from "./enrich.js";
import {
  createDocClient,
  DEFAULT_TABLE_NAME,
  persistToDynamoDB,
  saveToFile,
  shouldSkip,
} from "./persist.js";
import { buildUserMessage, loadSystemPrompt } from "./prompt.js";
import { renderReviewMd } from "./report.js";
import type { ProductSource } from "./types.js";
import type { BedrockRuntimeClient } from "@aws-sdk/client-bedrock-runtime";

const APPLY = process.argv.includes("--apply");
const FORCE = process.argv.includes("--force");

async function main(): Promise<void> {
  const products = loadProducts();
  const system = loadSystemPrompt();
  const client = createClient(REGION);

  if (APPLY) {
    await runApply(products, system, client);
  } else {
    await runDry(products, system, client);
  }
}

async function runDry(
  products: ProductSource[],
  system: string,
  client: BedrockRuntimeClient
): Promise<void> {
  const sample = products.slice(0, 3);
  console.log(
    `[dry] Enriquecendo ${sample.length} produtos (de ${products.length}) com ${CHAT_MODEL_ID} em ${REGION}...`
  );
  const outcomes: EnrichOutcome[] = [];
  for (const p of sample) {
    process.stdout.write(`[dry] → ${p.name} ... `);
    const o = await enrichOne(client, CHAT_MODEL_ID, system, p);
    console.log(
      o.ok ? "OK" : o.enrichment ? "REPROVADO (grounding)" : "INVÁLIDO (Zod)"
    );
    outcomes.push(o);
  }

  writeFileSync(REVIEW_FILE, renderReviewMd(outcomes, CHAT_MODEL_ID, REGION));
  const total: TokenUsage = outcomes.reduce(
    (acc, o) => ({
      inputTokens: acc.inputTokens + o.tokens.inputTokens,
      outputTokens: acc.outputTokens + o.tokens.outputTokens,
    }),
    { inputTokens: 0, outputTokens: 0 }
  );

  console.log(`\n[dry] Arquivo de revisão: ${REVIEW_FILE}`);
  console.log(
    `[dry] Tokens: ${total.inputTokens} in / ${total.outputTokens} out · Custo: ${formatUsd(costOf(total))}`
  );
  console.log(
    `[dry] Aprovados: ${outcomes.filter((o) => o.ok).length}/${outcomes.length} · Nada foi gravado (DynamoDB nem data/enriched/).`
  );
  console.log(
    `[dry] Revise o arquivo acima e, se aprovar, rode: AWS_PROFILE=aluno npm run enrich:apply`
  );
}

async function runApply(
  products: ProductSource[],
  system: string,
  client: BedrockRuntimeClient
): Promise<void> {
  // 1) Estimativa de tokens/custo ANTES de qualquer chamada.
  const fichaTokens = products.map((p) => estimateTokens(buildUserMessage(p)));
  const avgFicha = Math.round(
    fichaTokens.reduce((a, b) => a + b, 0) / products.length
  );
  const inputEst = products.length * (estimateTokens(system) + avgFicha);
  const outputEst = products.length * 500;
  const est: TokenUsage = { inputTokens: inputEst, outputTokens: outputEst };

  console.log("=== enrich:apply — estimativa ANTES de executar ===");
  console.log(`Produtos: ${products.length}`);
  console.log(`Tokens estimados: ~${inputEst} in / ~${outputEst} out`);
  console.log(`Custo estimado (Nova Micro): ${formatUsd(costOf(est))}`);
  console.log(
    `Tabela: ${DEFAULT_TABLE_NAME} · Região: ${REGION} · Modelo: ${CHAT_MODEL_ID}`
  );
  console.log("");

  // 2) Processa com retomada (pula arquivos já existentes) e backoff interno.
  const doc = createDocClient(REGION);
  let done = 0;
  let skipped = 0;
  let failed = 0;
  const usage: TokenUsage = { inputTokens: 0, outputTokens: 0 };

  for (const p of products) {
    if (shouldSkip(p.id, FORCE)) {
      console.log(`[skip] ${p.name} (já em data/enriched/)`);
      skipped += 1;
      continue;
    }
    process.stdout.write(`[apply] → ${p.name} ... `);
    const o = await enrichOne(client, CHAT_MODEL_ID, system, p);
    usage.inputTokens += o.tokens.inputTokens;
    usage.outputTokens += o.tokens.outputTokens;

    if (!o.ok || !o.enrichment) {
      console.log(o.enrichment ? "REPROVADO (grounding)" : "INVÁLIDO (Zod)");
      failed += 1;
      continue;
    }
    await persistToDynamoDB(doc, DEFAULT_TABLE_NAME, p.categoryId, p.id, o.enrichment);
    saveToFile(p.id, o.enrichment);
    console.log("gravado");
    done += 1;
  }

  console.log("\n=== Resumo ===");
  console.log(`Aplicados: ${done} · Pulados: ${skipped} · Falharam: ${failed}`);
  console.log(
    `Tokens reais: ${usage.inputTokens} in / ${usage.outputTokens} out · Custo: ${formatUsd(costOf(usage))}`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
