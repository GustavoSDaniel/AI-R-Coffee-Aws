/**
 * `npm run rag:sync` — dispara o job de ingestão da Knowledge Base e acompanha
 * até o término.
 *
 * Uso:
 *   RAG_KB_ID=<id> RAG_DATA_SOURCE_ID=<id> npm run rag:sync
 *
 * Os dois IDs são outputs do `cdk deploy` (KnowledgeBaseId / DataSourceId).
 * O perfil/usuário que roda o script precisa de `bedrock:StartIngestionJob` e
 * `bedrock:GetIngestionJob` sobre a Knowledge Base.
 */
import {
  BedrockAgentClient,
  StartIngestionJobCommand,
  GetIngestionJobCommand,
} from "@aws-sdk/client-bedrock-agent";
import { pathToFileURL } from "node:url";
import { DATA_SOURCE_ID, KB_ID, REGION } from "./config.js";

const client = new BedrockAgentClient({ region: REGION });

const POLL_INTERVAL_MS = 10_000;
const MAX_POLLS = 60; // ~10 min

/** Inicia a ingestão e devolve o ID do job. */
export async function startIngestion(
  kbId: string,
  dataSourceId: string
): Promise<string> {
  const res = await client.send(
    new StartIngestionJobCommand({
      knowledgeBaseId: kbId,
      dataSourceId,
    })
  );
  const jobId = res.ingestionJob?.ingestionJobId;
  if (!jobId) throw new Error("StartIngestionJob não retornou ingestionJobId.");
  return jobId;
}

/** Acompanha o job até o estado final; devolve o status. */
export async function waitForIngestion(
  kbId: string,
  dataSourceId: string,
  jobId: string
): Promise<string> {
  let status = "STARTING";
  for (let i = 0; i < MAX_POLLS; i++) {
    const res = await client.send(
      new GetIngestionJobCommand({
        knowledgeBaseId: kbId,
        dataSourceId,
        ingestionJobId: jobId,
      })
    );
    status = res.ingestionJob?.status ?? "UNKNOWN";
    console.log(`  [${i + 1}/${MAX_POLLS}] ${status}`);
    if (status !== "STARTING" && status !== "IN_PROGRESS") break;
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
  }
  return status;
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  if (!KB_ID || !DATA_SOURCE_ID) {
    console.error(
      "Defina RAG_KB_ID e RAG_DATA_SOURCE_ID (outputs do `cdk deploy`)."
    );
    process.exit(1);
  }
  try {
    const jobId = await startIngestion(KB_ID, DATA_SOURCE_ID);
    console.log(`Ingestão iniciada: ${jobId}`);
    const status = await waitForIngestion(KB_ID, DATA_SOURCE_ID, jobId);
    if (status === "COMPLETE") {
      console.log("✅ Sincronização concluída.");
    } else {
      console.error(`❌ Ingestão terminou com status ${status}.`);
      process.exit(1);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`❌ Falha ao sincronizar: ${msg}`);
    process.exit(1);
  }
}
