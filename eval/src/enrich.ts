/**
 * `npm run eval:enrich` — avaliação do enriquecimento do catálogo.
 *
 * Re-executa (local, determinístico, SEM Bedrock) a validação Zod + o grounding
 * check sobre os 25 arquivos aprovados em `data/enriched/`, para medir:
 *   - taxa de aprovação no grounding check;
 *   - alucinações (números/atributos factuais não fundamentados) — meta: 0.
 *
 * Resultados em `eval/results/enrich.json|csv`.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadProducts } from "../../enrichment/src/catalog.js";
import { checkGrounding } from "../../enrichment/src/grounding.js";
import {
  ProductEnrichmentSchema,
  type ProductEnrichment,
} from "../../enrichment/src/schema.js";
import { DATA_ENRICHED_DIR, ROOT_DIR, writeCsv, writeJson } from "./common.js";

function loadEnrichment(id: string): unknown | null {
  const path = join(DATA_ENRICHED_DIR, `${id}.json`);
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

function main(): void {
  const products = loadProducts();
  const rows: Array<Record<string, unknown>> = [];
  let schemaValid = 0;
  let grounded = 0;
  const findings: Array<{ product: string; field: string; token: string; reason: string }> = [];

  for (const p of products) {
    const raw = loadEnrichment(p.id);
    const zod = raw !== null ? ProductEnrichmentSchema.safeParse(raw) : null;
    const enr: ProductEnrichment | null =
      zod && zod.success ? (zod.data as ProductEnrichment) : null;

    let g = null;
    if (enr) {
      g = checkGrounding(p, enr);
      for (const f of g.findings) {
        findings.push({ product: p.name, field: f.field, token: f.token, reason: f.reason });
      }
    }

    if (zod?.success) schemaValid += 1;
    if (enr && g?.grounded) grounded += 1;

    rows.push({
      produto: p.name,
      categoria: p.categoryName,
      schema_zod: zod?.success ? "OK" : "FALHA",
      zod_error: zod && !zod.success ? zod.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") : "",
      grounding: enr ? (g?.grounded ? "OK" : "REPROVADO") : "—",
      alucinacoes: enr ? (g?.findings.length ?? 0) : null,
      resumoCurto_len: enr?.resumoCurto.length ?? null,
      termosDeBusca_n: enr?.termosDeBusca.length ?? null,
      perguntasFrequentes_n: enr?.perguntasFrequentes.length ?? null,
    });
  }

  const total = products.length;
  const approvalRate = total ? grounded / total : 0;
  const summary = {
    name: "enriquecimento",
    total_produtos: total,
    schema_validos: schemaValid,
    schema_rate: total ? schemaValid / total : 0,
    grounding_ok: grounded,
    grounding_approval_rate: approvalRate,
    alucinacoes_encontradas: findings.length,
    meta_zero_alucinacao: findings.length === 0,
    findings,
  };

  writeJson("enrich.json", { summary, produtos: rows });
  writeCsv("enrich.csv", rows);

  console.log("=== Enriquecimento ===");
  console.log(`Produtos: ${total}`);
  console.log(`Schema (Zod) válidos: ${schemaValid}/${total}`);
  console.log(`Grounding aprovado: ${grounded}/${total} (${(approvalRate * 100).toFixed(1)}%)`);
  console.log(`Alucinações (números/atributos não fundamentados): ${findings.length}`);
  if (findings.length > 0) {
    for (const f of findings) console.log(`  ✗ ${f.product} · ${f.field} · "${f.token}" · ${f.reason}`);
  }
}

main();
