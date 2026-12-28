import { test } from "node:test";
import assert from "node:assert/strict";
import { handler } from "../src/lambda.js";

type Res = { statusCode: number; body: string };

test("400 quando falta q", async () => {
  const res = (await handler({ queryStringParameters: {} })) as Res;
  assert.equal(res.statusCode, 400);
});

test("400 quando q é vazio", async () => {
  const res = (await handler({ queryStringParameters: { q: "   " } })) as Res;
  assert.equal(res.statusCode, 400);
});

test("400 quando q tem mais de 200 caracteres", async () => {
  const res = (await handler({ queryStringParameters: { q: "x".repeat(201) } })) as Res;
  assert.equal(res.statusCode, 400);
});

test("400 quando limit é inválido", async () => {
  const res = (await handler({ queryStringParameters: { q: "café", limit: "99" } })) as Res;
  assert.equal(res.statusCode, 400);
});

test("resposta 400 é JSON com mensagem", async () => {
  const res = (await handler({ queryStringParameters: {} })) as Res;
  const body = JSON.parse(res.body) as { message: string };
  assert.ok(body.message.length > 0);
});
