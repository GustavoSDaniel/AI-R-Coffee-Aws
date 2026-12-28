/**
 * Estimativa de custo das chamadas de chat (Amazon Nova Micro).
 *
 * Preços de referência por 1.000 tokens (USD), conforme `docs/desafio2/BEDROCK.md`
 * §3 — confirmar na página oficial antes de fechar.
 */
export const PRICE_INPUT_PER_1K = 0.000035; // Nova Micro input
export const PRICE_OUTPUT_PER_1K = 0.00014; // Nova Micro output

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
}

export function costOf(u: TokenUsage): number {
  return (
    (u.inputTokens / 1000) * PRICE_INPUT_PER_1K +
    (u.outputTokens / 1000) * PRICE_OUTPUT_PER_1K
  );
}

export function formatUsd(v: number): string {
  return `US$ ${v.toFixed(6)}`;
}

/** Estimativa grosseira de tokens a partir do comprimento do texto (≈4 chars/token). */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}
