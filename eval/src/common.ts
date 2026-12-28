/**
 * Utilitários compartilhados dos scripts de avaliação (Desafio 2).
 *
 * Resolve nomes→ids a partir de `frontend/products.json`, implementa as
 * métricas de ranking (hit@k, MRR, top1, % sem resultado) e os helpers de
 * escrita de resultados (JSON + CSV) em `eval/results/`.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SRC_DIR = dirname(fileURLToPath(import.meta.url));
/** Raiz do repositório. */
export const ROOT_DIR = resolve(SRC_DIR, "../..");
export const DATA_DIR = resolve(ROOT_DIR, "eval/data");
export const RESULTS_DIR = resolve(ROOT_DIR, "eval/results");
export const PRODUCTS_FILE = resolve(ROOT_DIR, "frontend/products.json");
export const DATA_ENRICHED_DIR = resolve(ROOT_DIR, "data/enriched");

/**
 * Endpoints / IDs reais do deploy (sobrescrevíveis por env). Os defaults
 * refletem o estado implantado das stacks `AirCoffee-Api` / `AirCoffee-Rag`.
 */
export const API_BASE = (
  process.env.EVAL_API_URL ?? "https://p4idctps18.execute-api.us-east-1.amazonaws.com"
).replace(/\/+$/, "");
export const KB_ID = process.env.RAG_KB_ID ?? "8DSUF3TVZE";
export const SEARCH_INDEX_BUCKET =
  process.env.SEARCH_INDEX_BUCKET ??
  "aircoffee-api-searchindexbucket0a41df31-0xhshvxqd7pk";
export const SEARCH_INDEX_KEY =
  process.env.SEARCH_INDEX_KEY ?? "embeddings.v1.json";

interface RawProduct {
  id: string;
  name: string;
}

export function loadRawProducts(): RawProduct[] {
  return (
    JSON.parse(readFileSync(PRODUCTS_FILE, "utf8")) as { content: RawProduct[] }
  ).content;
}

export function nameToId(): Map<string, string> {
  const m = new Map<string, string>();
  for (const p of loadRawProducts()) m.set(p.name, p.id);
  return m;
}

export function idToName(): Map<string, string> {
  const m = new Map<string, string>();
  for (const p of loadRawProducts()) m.set(p.id, p.name);
  return m;
}

/** Resolve nomes de produtos esperados para ids (ignora nomes desconhecidos). */
export function resolveExpected(
  names: string[],
  n2id: Map<string, string>,
): string[] {
  return names
    .map((n) => n2id.get(n))
    .filter((x): x is string => x !== undefined);
}

// ---------------------------------------------------------------------------
// Métricas de ranking
// ---------------------------------------------------------------------------

/** Fração de consultas em que algum item esperado aparece no top-k. */
export function hitAtK(
  ranked: string[][],
  expected: string[][],
  k: number,
): number {
  let hits = 0;
  let total = 0;
  for (let i = 0; i < ranked.length; i++) {
    const exp = expected[i];
    if (exp.length === 0) continue; // fora de domínio não conta para hit@k
    total += 1;
    const top = ranked[i].slice(0, k);
    if (top.some((id) => exp.includes(id))) hits += 1;
  }
  return total ? hits / total : 0;
}

/** Fração em que o 1º resultado é exatamente o esperado primário (expected[0]). */
export function top1Exact(ranked: string[][], expected: string[][]): number {
  let ok = 0;
  let total = 0;
  for (let i = 0; i < ranked.length; i++) {
    const exp = expected[i];
    if (exp.length === 0) continue;
    total += 1;
    if (ranked[i][0] === exp[0]) ok += 1;
  }
  return total ? ok / total : 0;
}

/** Mean Reciprocal Rank (0 quando nenhum esperado está no ranking). */
export function mrr(ranked: string[][], expected: string[][]): number {
  let sum = 0;
  let total = 0;
  for (let i = 0; i < ranked.length; i++) {
    const exp = expected[i];
    if (exp.length === 0) continue;
    total += 1;
    const rank = ranked[i].findIndex((id) => exp.includes(id));
    if (rank >= 0) sum += 1 / (rank + 1);
  }
  return total ? sum / total : 0;
}

/** Fração de consultas com resultado vazio. */
export function noResultRate(ranked: string[][]): number {
  if (ranked.length === 0) return 0;
  return ranked.filter((r) => r.length === 0).length / ranked.length;
}

/** Percentil linear (p em 0..100). */
export function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = ((p / 100) * (sorted.length - 1));
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

export function p50p95(vals: number[]): { p50: number; p95: number; n: number } {
  const sorted = [...vals].sort((a, b) => a - b);
  return { p50: percentile(sorted, 50), p95: percentile(sorted, 95), n: vals.length };
}

// ---------------------------------------------------------------------------
// Escrita de resultados
// ---------------------------------------------------------------------------

export function ensureResultsDir(): void {
  mkdirSync(RESULTS_DIR, { recursive: true });
}

export function writeJson(name: string, data: unknown): string {
  ensureResultsDir();
  const path = resolve(RESULTS_DIR, name);
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
  return path;
}

function csvCell(v: unknown): string {
  const s = v == null ? "" : String(v);
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function writeCsv(name: string, rows: Array<Record<string, unknown>>): string {
  ensureResultsDir();
  const path = resolve(RESULTS_DIR, name);
  if (rows.length === 0) {
    writeFileSync(path, "", "utf8");
    return path;
  }
  const cols = Object.keys(rows[0]);
  const lines = [
    cols.join(","),
    ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(",")),
  ];
  writeFileSync(path, lines.join("\n") + "\n", "utf8");
  return path;
}
