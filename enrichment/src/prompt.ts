/**
 * Monta o prompt do modelo a partir de `prompts/enriquecimento.md`.
 *
 * O arquivo é versionado (git) e traz um header `promptVersion`; a mesma versão
 * é gravada no metadado de cada enriquecimento (`schema.ts` → `PROMPT_VERSION`).
 * Os placeholders `{{MODELO_ID}}`, `{{PROMPT_VERSION}}` e `{{GERADO_EM}}` são
 * substituídos aqui antes do envio.
 */
import { readFileSync } from "node:fs";
import { PROMPT_FILE, CHAT_MODEL_ID } from "./config.js";
import { PROMPT_VERSION } from "./schema.js";
import type { ProductSource } from "./types.js";

export function loadSystemPrompt(
  modelId: string = CHAT_MODEL_ID,
  geradoEm: string = new Date().toISOString()
): string {
  const raw = readFileSync(PROMPT_FILE, "utf8");
  return raw
    .replaceAll("{{MODELO_ID}}", modelId)
    .replaceAll("{{PROMPT_VERSION}}", PROMPT_VERSION)
    .replaceAll("{{GERADO_EM}}", geradoEm);
}

/**
 * Mensagem do usuário = a ficha técnica (única fonte de verdade), sem o
 * `quantity` (placeholder 999999, não factual).
 */
export function buildUserMessage(source: ProductSource): string {
  const ficha = {
    id: source.id,
    nome: source.name,
    descricao: source.description,
    categoria: source.categoryName,
    preco: source.price,
    unidadeMedida: source.unitMeasure,
  };
  return [
    "Ficha técnica do produto (ÚNICA fonte de verdade — use somente estes dados):",
    "```json",
    JSON.stringify(ficha, null, 2),
    "```",
    "",
    "Gere agora SOMENTE o JSON de enriquecimento (sem comentários, sem texto ao redor).",
  ].join("\n");
}
