/**
 * Construção idempotente do índice de vetores.
 *
 * Para cada produto, calcula o hash do texto a embedar; se o produto já tem um
 * vetor com o MESMO hash no índice anterior, reutiliza (não chama o Bedrock de
 * novo). O vetor gravado é sempre normalizado.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type { SearchableProduct } from "./data.js";
import { buildProductText } from "./text.js";
import { normalize } from "./vector.js";
import type { ProductEmbedding, SearchIndex } from "./types.js";

export function hashText(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

export function loadIndexFile(path: string): SearchIndex | null {
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, "utf8")) as SearchIndex;
}

export function writeIndexFile(path: string, index: SearchIndex): void {
  writeFileSync(path, JSON.stringify(index, null, 2) + "\n");
}

export async function buildIndex(
  products: readonly SearchableProduct[],
  existing: SearchIndex | null,
  embed: (text: string) => Promise<number[]>,
  modelId: string,
  dimensions: number,
): Promise<SearchIndex> {
  const prevById = new Map((existing?.products ?? []).map((p) => [p.id, p]));
  const entries: ProductEmbedding[] = [];

  for (const p of products) {
    const text = buildProductText(p);
    const textHash = hashText(text);
    const prev = prevById.get(p.id);

    let vector: number[];
    if (
      prev &&
      prev.textHash === textHash &&
      prev.vector.length === dimensions
    ) {
      vector = prev.vector; // reutiliza — sem chamada ao Bedrock
    } else {
      vector = normalize(await embed(text));
    }

    entries.push({
      id: p.id,
      name: p.name,
      terms: p.termosDeBusca,
      textHash,
      vector,
    });
  }

  return {
    schema: "embeddings.v1",
    modelId,
    dimensions,
    generatedAt: new Date().toISOString(),
    count: entries.length,
    products: entries,
  };
}
