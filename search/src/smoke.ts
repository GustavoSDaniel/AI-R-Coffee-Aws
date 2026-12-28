/**
 * Smoke test da busca publicada — 10 consultas em português/inglês cobrindo
 * sinônimo, intenção, erro de digitação, inglês, consulta vaga e fora de
 * domínio. Bate na API publicada (`SEARCH_API_URL` = endpoint do API Gateway,
 * sem `/api/v1`) e resolve os ids para nomes usando o catálogo local.
 */
import { readFileSync } from "node:fs";
import { PRODUCTS_FILE } from "./config.js";

const API_URL = (process.env.SEARCH_API_URL ?? "").replace(/\/$/, "");
if (!API_URL) {
  console.error("Defina SEARCH_API_URL (endpoint do API Gateway, sem /api/v1).");
  process.exit(2);
}

const QUERIES: Array<{ q: string; note: string }> = [
  { q: "cafeteira de viagem", note: "sinônimo → Aeropress" },
  { q: "presente para quem ama café", note: "intenção → lifestyle/brindes" },
  { q: "prensa franceza", note: "erro de digitação → Prensa Francesa" },
  { q: "coffee grinder", note: "inglês → Moedor" },
  { q: "café", note: "vaga → vários produtos" },
  { q: "ração para cachorro", note: "fora de domínio → vazio" },
  { q: "moedor de café", note: "termo de busca aprovado" },
  { q: "caneca de capivara", note: "intenção → Caneca Capivara Barista" },
  { q: "espresso maker", note: "inglês → itens de espresso/cafeteira (sem máquina dedicada)" },
  { q: "fones de ouvido", note: "fora de domínio → vazio" },
];

const names = new Map<string, string>();
function loadNames(): void {
  const raw = JSON.parse(readFileSync(PRODUCTS_FILE, "utf8")) as {
    content: Array<{ id: string; name: string }>;
  };
  for (const p of raw.content) names.set(p.id, p.name);
}

async function main(): Promise<void> {
  loadNames();
  for (const { q, note } of QUERIES) {
    const url = `${API_URL}/api/v1/search?q=${encodeURIComponent(q)}&limit=5`;
    const res = await fetch(url);
    const body = (await res.json()) as {
      results?: Array<{ id: string; score: number }>;
      mode?: string;
      message?: string;
    };
    const top = (body.results ?? [])
      .map((r) => `${names.get(r.id) ?? r.id} (${r.score})`)
      .join(" · ");
    console.log(`\nQ: "${q}"  [${note}]`);
    console.log(`  HTTP ${res.status} · mode=${body.mode ?? "-"}`);
    console.log(`  → ${top || "(vazio)"}`);
    if (body.message) console.log(`  msg: ${body.message}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
