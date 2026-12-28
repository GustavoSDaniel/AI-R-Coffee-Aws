/**
 * Núcleo do enriquecimento: chama o modelo, parseia/valida o JSON e roda o
 * grounding check. Sem efeitos colaterais de I/O (a persistência fica em
 * `persist.ts`) — por isso é facilmente testável com mocks.
 */
import type { BedrockRuntimeClient } from "@aws-sdk/client-bedrock-runtime";
import { converse } from "./bedrock.js";
import { checkGrounding, type GroundingResult } from "./grounding.js";
import {
  ProductEnrichmentSchema,
  type ProductEnrichment,
} from "./schema.js";
import { buildUserMessage } from "./prompt.js";
import { MAX_TOKENS, TEMPERATURE } from "./config.js";
import type { ProductSource } from "./types.js";

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface EnrichOutcome {
  source: ProductSource;
  /** Texto bruto retornado pelo modelo (para auditoria/inspeção). */
  rawText: string;
  /** Enriquecimento parseado+validado, ou null se o JSON/forma for inválido. */
  enrichment: ProductEnrichment | null;
  /** Mensagem de erro de validação (Zod), se houver. */
  zodError: string | null;
  /** Resultado do grounding, ou null se não houve enrichment válido. */
  grounding: GroundingResult | null;
  tokens: TokenUsage;
  latencyMs: number;
  /** true somente se parseou, validou E está fundamentado na ficha. */
  ok: boolean;
}

/** Extrai o objeto JSON da saída do modelo (tolerante a fences e texto ao redor). */
export function parseJsonFromModel(text: string): unknown {
  let t = text.trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  const start = t.indexOf("{");
  const end = t.lastIndexOf("}");
  if (start !== -1 && end > start) t = t.slice(start, end + 1);
  try {
    return JSON.parse(t);
  } catch {
    return null;
  }
}

const RETRYABLE = new Set([
  "ThrottlingException",
  "ServiceUnavailableException",
  "InternalServerException",
  "ModelNotReadyException",
  "ModelTimeoutException",
]);

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export interface BackoffOptions {
  maxRetries?: number;
  baseDelayMs?: number;
}

/**
 * Chama o `converse` com backoff exponencial para erros transitórios
 * (throttling/serviço/modelo não pronto) — requisito do `enrich:apply`.
 */
export async function converseWithBackoff(
  client: BedrockRuntimeClient,
  modelId: string,
  system: string,
  user: string,
  opts: BackoffOptions = {}
): ReturnType<typeof converse> {
  const maxRetries = opts.maxRetries ?? 4;
  const baseDelayMs = opts.baseDelayMs ?? 500;
  let attempt = 0;
  for (;;) {
    try {
      return await converse(client, {
        modelId,
        system,
        user,
        temperature: TEMPERATURE,
        maxTokens: MAX_TOKENS,
      });
    } catch (err) {
      const name = (err as { name?: string })?.name ?? "";
      if (!RETRYABLE.has(name) || attempt >= maxRetries) throw err;
      attempt += 1;
      await sleep(baseDelayMs * 2 ** (attempt - 1));
    }
  }
}

async function enrichAttempt(
  client: BedrockRuntimeClient,
  modelId: string,
  system: string,
  source: ProductSource
): Promise<EnrichOutcome> {
  const res = await converseWithBackoff(
    client,
    modelId,
    system,
    buildUserMessage(source)
  );

  let enrichment: ProductEnrichment | null = null;
  let zodError: string | null = null;
  let grounding: GroundingResult | null = null;

  const parsed = parseJsonFromModel(res.text);
  if (parsed === null) {
    zodError = "saída não é JSON válido";
  } else {
    const result = ProductEnrichmentSchema.safeParse(parsed);
    if (!result.success) {
      zodError = result.error.issues
        .map((i) => `${i.path.join(".") || "raiz"}: ${i.message}`)
        .join("; ");
    } else {
      enrichment = result.data;
      grounding = checkGrounding(source, enrichment);
    }
  }

  return {
    source,
    rawText: res.text,
    enrichment,
    zodError,
    grounding,
    tokens: { inputTokens: res.inputTokens, outputTokens: res.outputTokens },
    latencyMs: res.latencyMs,
    ok: enrichment !== null && grounding !== null && grounding.grounded,
  };
}

/**
 * Enriquecimento com retry limitado: o modelo (mesmo em temperatura baixa) pode
 * amostrar uma saída com um número inventado em um dos samples. Re-promptamos
 * até `maxAttempts` vezes e aceitamos o primeiro resultado fundamentado; o
 * `tokens` retornado soma todas as tentativas (custo real).
 */
export async function enrichOne(
  client: BedrockRuntimeClient,
  modelId: string,
  system: string,
  source: ProductSource,
  maxAttempts = 3
): Promise<EnrichOutcome> {
  let last: EnrichOutcome | null = null;
  const totalTokens = { inputTokens: 0, outputTokens: 0 };
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const outcome = await enrichAttempt(client, modelId, system, source);
    totalTokens.inputTokens += outcome.tokens.inputTokens;
    totalTokens.outputTokens += outcome.tokens.outputTokens;
    last = outcome;
    if (outcome.ok) break;
  }
  return { ...last!, tokens: totalTokens };
}
