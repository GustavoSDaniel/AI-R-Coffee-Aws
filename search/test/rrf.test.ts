import { test } from "node:test";
import assert from "node:assert/strict";
import { reciprocalRankFusion } from "../src/rrf.js";

test("item no topo dos dois rankings pontua mais", () => {
  const fused = reciprocalRankFusion(
    [
      ["a", "b", "c"],
      ["a", "c", "b"],
    ],
    60,
  );
  assert.ok((fused.get("a") ?? 0) > (fused.get("b") ?? 0));
  assert.ok((fused.get("a") ?? 0) > (fused.get("c") ?? 0));
});

test("cada topo de ranking disjunto soma 1/(k+1)", () => {
  const fused = reciprocalRankFusion([["a"], ["b"]], 60);
  assert.ok(Math.abs((fused.get("a") ?? 0) - 1 / 61) < 1e-9);
  assert.ok(Math.abs((fused.get("b") ?? 0) - 1 / 61) < 1e-9);
});
