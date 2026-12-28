/**
 * Testes de idempotência e retomada (persistência). Sem Bedrock.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildUpdateCommandParams,
  enrichmentFilePath,
  shouldSkip,
  toDynamoEnrichment,
} from "../src/persist.js";
import { cappuccinoSource, makeGoodEnrichment } from "./fixtures.js";

test("buildUpdateCommandParams é determinístico (mesma entrada → mesmo comando)", () => {
  const enr = makeGoodEnrichment(cappuccinoSource);
  const a = buildUpdateCommandParams(
    "ai-r-coffee",
    cappuccinoSource.categoryId,
    cappuccinoSource.id,
    enr,
    "2026-12-24T00:00:00.000Z"
  );
  const b = buildUpdateCommandParams(
    "ai-r-coffee",
    cappuccinoSource.categoryId,
    cappuccinoSource.id,
    enr,
    "2026-12-24T00:00:00.000Z"
  );
  assert.deepEqual(a, b);
});

test("UpdateItem usa PK/SK do single-table e SET idempotente", () => {
  const enr = makeGoodEnrichment(cappuccinoSource);
  const p = buildUpdateCommandParams(
    "ai-r-coffee",
    cappuccinoSource.categoryId,
    cappuccinoSource.id,
    enr
  );
  assert.equal(p.TableName, "ai-r-coffee");
  assert.equal(p.Key.PK, `CAT#${cappuccinoSource.categoryId}`);
  assert.equal(p.Key.SK, `PROD#${cappuccinoSource.id}`);
  assert.equal(p.UpdateExpression, "SET enrichment = :e, enrichedAt = :t");
});

test("toDynamoEnrichment remove atributos null e preserva os preenchidos", () => {
  const enr = makeGoodEnrichment(cappuccinoSource);
  const out = toDynamoEnrichment(enr) as { atributos: Record<string, unknown> };
  assert.equal(out.atributos.categoria, "Café");
  assert.equal(out.atributos.preco, "16.50");
  assert.ok(!("origem" in out.atributos));
  assert.ok(!("peso" in out.atributos));
  assert.ok(!("alergenos" in out.atributos));
});

test("enrichmentFilePath é determinístico", () => {
  const a = enrichmentFilePath(cappuccinoSource.id);
  const b = enrichmentFilePath(cappuccinoSource.id);
  assert.equal(a, b);
  assert.ok(a.endsWith(`${cappuccinoSource.id}.json`));
});

test("shouldSkip: retomada pula arquivo existente, exceto com --force", () => {
  const dir = mkdtempSync(join(tmpdir(), "enrich-test-"));
  try {
    const id = "f0a941e7-36aa-4438-a0e5-fc63a961e560";
    // sem arquivo → não pula
    assert.equal(shouldSkip(id, false, dir), false);
    // cria o arquivo → passa a pular
    writeFileSync(join(dir, `${id}.json`), "{}", "utf8");
    assert.equal(shouldSkip(id, false, dir), true);
    // --force → não pula mesmo com arquivo
    assert.equal(shouldSkip(id, true, dir), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
