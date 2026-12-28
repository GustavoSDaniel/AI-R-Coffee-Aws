/**
 * Configuração central do assistente de chat (Desafio 2, Parte final).
 *
 * Os valores sensíveis (modelo, limiares, timeouts, KB) têm default e podem ser
 * sobrescritos por variáveis de ambiente — o CDK injeta os mesmos nomes na
 * Lambda. O prompt do sistema fica em `prompts/agente-sistema.md` (versionado),
 * carregado via loader de texto do esbuild.
 */

/** Região do projeto (us-east-1). */
export const REGION = process.env.AWS_REGION ?? "us-east-1";

/** Modelo de chat (BEDROCK.md §2 / decisão D5). */
export const CHAT_MODEL_ID =
  process.env.CHAT_MODEL_ID ?? "amazon.nova-micro-v1:0";

/** ID da Knowledge Base (output `KnowledgeBaseId` do `cdk deploy` do RagStack). */
export const KB_ID = process.env.RAG_KB_ID ?? "";

/** Bucket privado do índice de busca (mesmo do `search`). */
export const SEARCH_INDEX_BUCKET = process.env.SEARCH_INDEX_BUCKET ?? "";
/** Chave do objeto de índice no bucket. */
export const SEARCH_INDEX_KEY =
  process.env.SEARCH_INDEX_KEY ?? "embeddings.v1.json";

/** Modelo de embeddings (para `buscar_produtos` reaproveitar a busca do P4). */
export const EMBEDDING_MODEL_ID =
  process.env.EMBEDDING_MODEL_ID ?? "amazon.titan-embed-text-v2:0";
export const EMBEDDING_DIMENSIONS = intEnv("EMBEDDING_DIMENSIONS", 1024);
export const MIN_RELEVANCE_COSINE = floatEnv("MIN_RELEVANCE_COSINE", 0.16);
export const SEMANTIC_RANK_THRESHOLD = floatEnv("SEMANTIC_RANK_THRESHOLD", 0.25);
export const EMBED_TIMEOUT_MS = intEnv("EMBED_TIMEOUT_MS", 2000);
export const RRF_K = floatEnv("RRF_K", 60);

/** Máximo de mensagens aceitas do cliente (as últimas, sem persistência). */
export const MAX_MESSAGES = 6;
/** Tamanho máximo de cada mensagem do USUÁRIO (entrada). */
export const MAX_MESSAGE_CHARS = 500;
/**
 * Teto para mensagens `assistant` do histórico reenviado pelo cliente. São as
 * NOSSAS próprias respostas (já limitadas por `MAX_OUTPUT_TOKENS` ≈ 400 tokens),
 * então não podem ser rejeitadas por `MAX_MESSAGE_CHARS` — senão a 2ª pergunta
 * de uma conversa falha quando a 1ª resposta passa de 500 caracteres. O teto
 * generoso só evita injeção de histórico arbitrariamente longo.
 */
export const MAX_ASSISTANT_CHARS = 4000;

/** Laço do agente: no máximo 3 iterações (tool use). */
export const MAX_ITERATIONS = 3;
/** Teto de tokens da resposta (mantém a chamada abaixo do timeout de 29 s). */
export const MAX_OUTPUT_TOKENS = 400;

/** Quantos trechos a `buscar_faq` devolve (4 a 5, descartando abaixo do limiar). */
export const FAQ_MAX_RESULTS = 5;
/** Limiar de score do Retrieve abaixo do qual o trecho é descartado. */
export const FAQ_MIN_SCORE = floatEnv("FAQ_MIN_SCORE", 0.5);
/** Quantos produtos a `buscar_produtos` devolve ao modelo. */
export const PRODUCT_MAX_RESULTS = 5;

/**
 * Interruptor de emergência: se a env `CHAT_ENABLED` for "false", a Lambda
 * responde 503 sem chamar o Bedrock (desliga o assistente sem redeploy).
 */
export const CHAT_ENABLED = process.env.CHAT_ENABLED !== "false";

/** Guardrail opcional (decisão D6) — aplicado só se ambos forem informados. */
export const GUARDRAIL_ID = process.env.GUARDRAIL_ID ?? "";
export const GUARDRAIL_VERSION = process.env.GUARDRAIL_VERSION ?? "";

function intEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  const n = raw == null ? NaN : Number(raw);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

function floatEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  const n = raw == null ? NaN : Number(raw);
  return Number.isFinite(n) ? n : fallback;
}
