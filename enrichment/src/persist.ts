/**
 * Persistência dos resultados aprovados:
 *  1. arquivo `data/enriched/<id>.json` (registro completo, com `null`s);
 *  2. `UpdateItem` no DynamoDB — adiciona os atributos `enrichment` e
 *     `enrichedAt` ao item existente, **sem** alterar o schema da tabela
 *     (nenhum resource replacement no CDK).
 *
 * Detalhe de DynamoDB: valores de Map não aceitam `null`. Por isso, ao gravar,
 * os atributos com valor `null` (ausentes na ficha) são omitidos — semanticamente
 * idêntico a "não informado". O arquivo JSON preserva os `null`s para auditoria.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { DATA_ENRICHED_DIR } from "./config.js";
import type { ProductEnrichment } from "./schema.js";

export const DEFAULT_TABLE_NAME = "ai-r-coffee";

export function createDocClient(region: string): DynamoDBDocumentClient {
  return DynamoDBDocumentClient.from(new DynamoDBClient({ region }));
}

/** Cópia própria para DynamoDB: remove `atributos` com valor `null`. */
export function toDynamoEnrichment(
  enr: ProductEnrichment
): Record<string, unknown> {
  const atributos = Object.fromEntries(
    Object.entries(enr.atributos).filter(([, v]) => v !== null)
  );
  return { ...enr, atributos };
}

export function saveToFile(
  productId: string,
  enr: ProductEnrichment
): string {
  mkdirSync(DATA_ENRICHED_DIR, { recursive: true });
  const path = enrichmentFilePath(productId);
  writeFileSync(path, JSON.stringify(enr, null, 2) + "\n", "utf8");
  return path;
}

export function enrichmentFilePath(
  productId: string,
  baseDir: string = DATA_ENRICHED_DIR
): string {
  return join(baseDir, `${productId}.json`);
}

/**
 * Predicado de retomada (resumable): pula produtos que já têm
 * `data/enriched/<id>.json`, exceto com `--force`. `baseDir` é injetável p/ teste.
 */
export function shouldSkip(
  productId: string,
  force: boolean,
  baseDir: string = DATA_ENRICHED_DIR
): boolean {
  return !force && existsSync(enrichmentFilePath(productId, baseDir));
}

export interface UpdateParams {
  TableName: string;
  Key: Record<string, string>;
  UpdateExpression: string;
  ExpressionAttributeValues: Record<string, unknown>;
}

/**
 * Parâmetros do `UpdateItem` — função PURA (sem I/O) para teste de idempotência.
 * PK/SK seguem o single-table design: `CAT#<categoryId>` / `PROD#<productId>`.
 */
export function buildUpdateCommandParams(
  tableName: string,
  categoryId: string,
  productId: string,
  enr: ProductEnrichment,
  now: string = new Date().toISOString()
): UpdateParams {
  return {
    TableName: tableName,
    Key: { PK: `CAT#${categoryId}`, SK: `PROD#${productId}` },
    UpdateExpression: "SET enrichment = :e, enrichedAt = :t",
    ExpressionAttributeValues: {
      ":e": toDynamoEnrichment(enr),
      ":t": now,
    },
  };
}

/**
 * `UpdateItem` SET — idempotente por construção (mesma entrada → mesmo estado).
 */
export async function persistToDynamoDB(
  doc: DynamoDBDocumentClient,
  tableName: string,
  categoryId: string,
  productId: string,
  enr: ProductEnrichment
): Promise<void> {
  await doc.send(
    new UpdateCommand(
      buildUpdateCommandParams(tableName, categoryId, productId, enr)
    )
  );
}
