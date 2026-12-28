/**
 * Inventário do catálogo: lê `frontend/products.json` (a mesma fonte que o
 * frontend consome) e resolve o nome legível de cada categoria a partir dos IDs
 * fixos do seed (`infra/lib/api-stack.ts:228-235`).
 *
 * O preço é normalizado para string com 2 casas decimais (`toFixed(2)`), já que
 * o JSON numérico perde os zeros à direita (18.00 → 18). Assim o preço fica
 * idêntico ao gravado no DynamoDB pelo seed.
 */
import { readFileSync } from "node:fs";
import { PRODUCTS_FILE } from "./config.js";
import type { ProductSource } from "./types.js";

const CATEGORY_NAMES: Record<string, string> = {
  "0cc5fb9e-93a6-4251-ac87-0ba755d729d2": "Café",
  "6356afbf-81b4-4322-8f04-d2fa86a44176": "Acessórios",
  "a53f6849-37eb-4450-a7ca-dd00a22b68f9": "Lifestyle",
};

interface RawProduct {
  id: string;
  categoryId: string;
  name: string;
  description: string;
  quantity?: number;
  unitMeasure: string;
  price: number | string;
  imageUrl?: string;
  active?: boolean;
}

export function loadProducts(): ProductSource[] {
  const raw = JSON.parse(readFileSync(PRODUCTS_FILE, "utf8")) as {
    content: RawProduct[];
  };
  return raw.content.map((p): ProductSource => {
    const price =
      typeof p.price === "number" ? p.price.toFixed(2) : String(p.price);
    return {
      id: p.id,
      categoryId: p.categoryId,
      categoryName: CATEGORY_NAMES[p.categoryId] ?? "Desconhecida",
      name: p.name,
      description: p.description,
      price,
      quantity: p.quantity ?? 999999,
      unitMeasure: p.unitMeasure,
      imageUrl: p.imageUrl ?? "",
    };
  });
}
