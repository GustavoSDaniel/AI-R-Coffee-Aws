/**
 * Gera o arquivo de revisão (`enriquecimento-revisao.md`) do dry-run:
 * fonte × saída lado a lado + resultado do grounding, para revisão humana.
 */
import type { EnrichOutcome } from "./enrich.js";

export function renderReviewMd(
  outcomes: EnrichOutcome[],
  modelId: string,
  region: string
): string {
  const lines: string[] = [];
  lines.push("# Revisão de Enriquecimento — Bedrock (dry-run)");
  lines.push("");
  lines.push(
    `> Modelo: \`${modelId}\` · Região: \`${region}\` · Prompt: \`prompts/enriquecimento.md\` (v1.0.0)`
  );
  lines.push(">");
  lines.push(
    "> **Arquivo para revisão humana.** Confira, em cada produto, a fonte (ficha) × saída e o resultado do grounding. Nada foi gravado em DynamoDB nem em `data/enriched/`. Só rode `npm run enrich:apply` após seu **ok**."
  );
  lines.push("");

  lines.push("| # | Produto | Zod | Grounding | Tokens (in/out) | Latência |");
  lines.push("|---|---|---|---|---|---|");
  outcomes.forEach((o, i) => {
    const zod = o.enrichment ? "OK" : `✗ ${o.zodError ?? ""}`.slice(0, 40);
    const g = o.enrichment
      ? o.grounding?.grounded
        ? "OK"
        : "⚠ REPROVADO"
      : "—";
    lines.push(
      `| ${i + 1} | ${o.source.name} | ${zod} | ${g} | ${o.tokens.inputTokens}/${o.tokens.outputTokens} | ${o.latencyMs} ms |`
    );
  });
  lines.push("");

  outcomes.forEach((o, i) => lines.push(...renderOne(i + 1, o)));
  return lines.join("\n") + "\n";
}

function renderOne(n: number, o: EnrichOutcome): string[] {
  const s = o.source;
  const out: string[] = [];
  out.push(`## ${n}. ${s.name} \`(${s.id})\``);
  out.push("");

  out.push("### Fonte (ficha técnica)");
  out.push("");
  out.push(`- **Nome:** ${s.name}`);
  out.push(`- **Descrição:** ${s.description}`);
  out.push(
    `- **Categoria:** ${s.categoryName} · **Preço:** ${s.price} · **Unidade:** ${s.unitMeasure}`
  );
  out.push("");

  out.push("### Saída do modelo");
  out.push("");
  out.push("```json");
  out.push(
    o.enrichment
      ? JSON.stringify(o.enrichment, null, 2)
      : `// saída inválida — texto bruto:\n${o.rawText}`
  );
  out.push("```");
  out.push("");

  out.push("### Validação (Zod)");
  out.push("");
  out.push(o.enrichment ? "- ✅ Válido" : `- ❌ ${o.zodError}`);
  out.push("");

  out.push("### Grounding (números/unidades/atributos factuais)");
  out.push("");
  if (o.enrichment && o.grounding) {
    if (o.grounding.grounded) {
      out.push("- ✅ Fundamentado na ficha — nenhuma divergência.");
    } else {
      out.push("- ❌ **REPROVADO** — divergências encontradas:");
      out.push("");
      for (const f of o.grounding.findings) {
        out.push(`  - \`${f.field}\`: ${f.reason} (token: \`${f.token}\`)`);
      }
    }
  } else {
    out.push("- — (não avaliado: enriquecimento inválido)");
  }
  out.push("");

  out.push("### Uso de tokens");
  out.push("");
  out.push(
    `- Entrada: ${o.tokens.inputTokens} · Saída: ${o.tokens.outputTokens} · Latência: ${o.latencyMs} ms`
  );
  out.push("");
  out.push("---");
  out.push("");
  return out;
}
