import { test } from "node:test";
import assert from "node:assert/strict";
import { TimeoutError, withTimeout } from "../src/timeout.js";

test("resolve antes do timeout", async () => {
  const value = await withTimeout(Promise.resolve(42), 100);
  assert.equal(value, 42);
});

test("rejeita com TimeoutError quando estoura", async () => {
  await assert.rejects(
    withTimeout(new Promise(() => {}), 20),
    TimeoutError,
  );
});
