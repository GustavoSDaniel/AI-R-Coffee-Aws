/**
 * `npm run eval:geo` — avaliação do GEO (catálogo achável por agentes).
 *
 * 1) Re-executa `geo:validate` (local) e `geo:validate --remote` e captura a
 *    taxa de aprovação (checagens OK vs erros/avisos).
 * 2) "Teste simples": 1 chamada Converse (Nova Micro) em que o modelo lê
 *    SOMENTE `frontend/llms.txt` e `frontend/catalog.json` e responde 10
 *    perguntas de compra — avaliação à mão no relatório.
 *
 * Resultados em `eval/results/geo.json|csv`.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { BedrockRuntimeClient, ConverseCommand } from "@aws-sdk/client-bedrock-runtime";
import { DATA_DIR, ROOT_DIR, writeCsv, writeJson } from "./common.js";

const REGION = process.env.AWS_REGION ?? "us-east-1";
const CHAT_MODEL_ID = process.env.CHAT_MODEL_ID ?? "amazon.nova-micro-v1:0";

interface GeoQuestion {
  id: string;
  question: string;
  expected: string;
}

function runValidate(args: string[]): { stdout: string } {
  const out = execFileSync(
    "npx",
    ["tsx", "geo/src/validate.ts", ...args],
    { cwd: ROOT_DIR, encoding: "utf8" },
  );
  return { stdout: out };
}

function parseSummary(stdout: string): { errors: number; warns: number; ok: number } {
  const m = stdout.match(/(\d+) erro\(s\) · (\d+) aviso\(s\) · (\d+) OK/);
  if (!m) return { errors: -1, warns: -1, ok: -1 };
  return { errors: Number(m[1]), warns: Number(m[2]), ok: Number(m[3]) };
}

async function geoSimpleTest(): Promise<void> {
  const llms = readFileSync(`${ROOT_DIR}/frontend/llms.txt`, "utf8");
  const catalog = readFileSync(`${ROOT_DIR}/frontend/catalog.json`, "utf8");
  const questions = JSON.parse(
    readFileSync(`${DATA_DIR}/geo-questions.json`, "utf8"),
  ) as { questions: GeoQuestion[] };

  const system =
    "Você é um assistente de compras. Responda usando EXCLUSIVAMENTE as informações " +
    "dos dois documentos fornecidos pelo usuário (um arquivo llms.txt e um catalog.json " +
    "de uma loja de café). Não invente dados que não estejam nesses documentos. " +
    "Responda apenas com um objeto JSON no formato {\"respostas\":[{\"id\":\"g01\",\"resposta\":\"...\"}]}, " +
    "uma entrada por pergunta, sem texto antes ou depois.";

  const qs = questions.questions
    .map((q) => `${q.id}: ${q.question}`)
    .join("\n");
  const user = `Documento 1 — llms.txt:\n${llms}\n\nDocumento 2 — catalog.json:\n${catalog}\n\nPerguntas:\n${qs}`;

  const client = new BedrockRuntimeClient({ region: REGION });
  const t0 = Date.now();
  const res = await client.send(
    new ConverseCommand({
      modelId: CHAT_MODEL_ID,
      system: [{ text: system }],
      messages: [{ role: "user", content: [{ text: user }] }],
      inferenceConfig: { temperature: 0, maxTokens: 1000 },
    }),
  );
  const latencyMs = Date.now() - t0;
  const text = (res.output?.message?.content ?? [])
    .map((c) => (c as { text?: string }).text ?? "")
    .join("");

  const record = {
    name: "geo-teste-simples",
    modelId: CHAT_MODEL_ID,
    input_tokens: res.usage?.inputTokens ?? 0,
    output_tokens: res.usage?.outputTokens ?? 0,
    latency_ms: latencyMs,
    questions: questions.questions,
    raw_answer: text,
  };
  writeJson("geo.json", record);
  writeCsv(
    "geo.csv",
    questions.questions.map((q) => ({ id: q.id, question: q.question, expected: q.expected, answer: "" })),
  );
  console.log(`\n[geo] teste simples: ${record.input_tokens} in / ${record.output_tokens} out · ${latencyMs} ms`);
  console.log(`[geo] resposta bruta:\n${text.slice(0, 2000)}`);
}

async function main(): Promise<void> {
  console.log("[geo:validate] local ...");
  const local = parseSummary(runValidate([]).stdout);
  console.log("[geo:validate] remote ...");
  const remote = parseSummary(runValidate(["--remote"]).stdout);

  const approvalRate = (o: { errors: number; warns: number; ok: number }) =>
    o.ok >= 0 ? o.ok / (o.ok + o.errors + o.warns) : -1;

  const summary = {
    name: "geo",
    local: { ...local, approval_rate: approvalRate(local) },
    remote: { ...remote, approval_rate: approvalRate(remote) },
  };
  writeJson("geo-validate.json", summary);
  console.log(
    `[geo] local: ${local.errors} erros · ${local.warns} avisos · ${local.ok} OK`,
  );
  console.log(
    `[geo] remote: ${remote.errors} erros · ${remote.warns} avisos · ${remote.ok} OK`,
  );

  await geoSimpleTest();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
