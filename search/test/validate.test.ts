import { test } from "node:test";
import assert from "node:assert/strict";
import { validateLimit, validateQuery } from "../src/validate.js";

test("q válido faz trim", () => {
  const r = validateQuery("  café  ");
  assert.equal(r.ok, true);
  if (r.ok) assert.equal(r.value, "café");
});

test("q ausente é rejeitado", () => {
  assert.equal(validateQuery(undefined).ok, false);
});

test("q vazio é rejeitado", () => {
  assert.equal(validateQuery("   ").ok, false);
});

test("q remove caracteres de controle", () => {
  const r = validateQuery("a\u0000b\u001f");
  assert.equal(r.ok, true);
  if (r.ok) assert.equal(r.value, "ab");
});

test("q com 201 caracteres é rejeitado", () => {
  assert.equal(validateQuery("x".repeat(201)).ok, false);
});

test("q com 200 caracteres é aceito", () => {
  assert.equal(validateQuery("x".repeat(200)).ok, true);
});

test("limit usa default quando ausente", () => {
  const r = validateLimit(undefined);
  assert.equal(r.ok, true);
  if (r.ok) assert.equal(r.value, 8);
});

test("limit respeita o intervalo 1..20", () => {
  assert.equal(validateLimit("1").ok, true);
  assert.equal(validateLimit("20").ok, true);
  assert.equal(validateLimit("0").ok, false);
  assert.equal(validateLimit("21").ok, false);
});

test("limit não inteiro é rejeitado", () => {
  assert.equal(validateLimit("abc").ok, false);
  assert.equal(validateLimit("1.5").ok, false);
});
