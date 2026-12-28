/**
 * `npm run rag:smoke` — 5 perguntas em português via `Retrieve`, imprimindo os
 * trechos recuperados e os scores.
 *
 * Uso:
 *   RAG_KB_ID=<id> npm run rag:smoke
 *
 * O perfil/usuário que roda o script precisa de `bedrock:Retrieve` sobre a
 * Knowledge Base (o embedding da consulta é feito pela própria KB).
 */
import {
  BedrockAgentRuntimeClient,
  RetrieveCommand,
} from "@aws-sdk/client-bedrock-agent-runtime";
import { pathToFileURL } from "node:url";
import { KB_ID, REGION } from "./config.js";

const client = new BedrockAgentRuntimeClient({ region: REGION });

const QUESTIONS = [
  "Quais são as categorias de produtos da loja?",
  "Como faço para comprar um produto?",
  "Como preparar café na prensa francesa?",
  "Quais acessórios a loja vende?",
];

/** Consulta a KB e devolve os resultados crus. */
export async function retrieve(kbId: string, question: string) {
  const res = await client.send(
    new RetrieveCommand({
      knowledgeBaseId: kbId,
      retrievalQuery: { text: question },
    })
  );
  return res.retrievalResults ?? [];
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  if (!KB_ID) {
    console.error("Defina RAG_KB_ID (output `KnowledgeBaseId` do `cdk deploy`).");
    process.exit(1);
  }
  try {
    for (const q of QUESTIONS) {
      console.log(`\n### ${q}`);
      const results = await retrieve(KB_ID, q);
      if (results.length === 0) {
        console.log("  (nenhum trecho recuperado)");
        continue;
      }
      for (const r of results) {
        const score = r.score ?? 0;
        const text = (r.content?.text ?? "").replace(/\s+/g, " ").trim();
        console.log(`  [${score.toFixed(4)}] ${text.slice(0, 240)}`);
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`❌ Falha no smoke: ${msg}`);
    process.exit(1);
  }
}
