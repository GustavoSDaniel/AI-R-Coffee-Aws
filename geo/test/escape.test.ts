import { test } from "node:test";
import assert from "node:assert/strict";
import { escapeHtml, jsonLdScript } from "../src/escape.js";

test("escapeHtml neutraliza tags e aspas", () => {
  assert.equal(
    escapeHtml(`<script>alert("x")</script>`),
    "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;"
  );
  assert.equal(escapeHtml("a & b < c > d"), "a &amp; b &lt; c &gt; d");
});

test("jsonLdScript escapa </script> como \\u003c e permanece JSON válido", () => {
  const payload = "</script><img src=x onerror=alert(1)>";
  const out = jsonLdScript({ "@context": "https://schema.org/", name: payload });

  const body = out.slice(out.indexOf(">") + 1, out.lastIndexOf("</script>"));

  // Nenhum fechamento literal de script pode aparecer dentro do corpo.
  assert.ok(!body.includes("</script>"), "corpo não pode conter </script> literal");
  assert.ok(body.includes("\\u003c/script\\u003e"), "deve usar o escape \\u003c");

  // O corpo ainda é JSON válido e preserva o valor original.
  const parsed = JSON.parse(body) as { name: string };
  assert.equal(parsed.name, payload);
});

test("jsonLdScript escapa & e U+2028 (robustez)", () => {
  const out = jsonLdScript({ text: "a & b\u2028c" });
  assert.ok(out.includes("\\u0026"));
  assert.ok(out.includes("\\u2028"));
});
