/**
 * CLI do índice de busca: `npm run embed:catalog`.
 *
 * Gera `search/embeddings.v1.json` (idempotente: só reembeda o que mudou) e,
 * se `SEARCH_INDEX_BUCKET` estiver definido, envia para o bucket privado criado
 * pela stack. Credenciais: cadeia default do SDK (AWS_PROFILE=aluno / SSO).
 */
import { readFileSync } from "node:fs";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createEmbedClient, embedText } from "./bedrock.js";
import {
  EMBEDDING_DIMENSIONS,
  EMBEDDING_MODEL_ID,
  INDEX_BUCKET,
  INDEX_FILE,
  INDEX_KEY,
  REGION,
} from "./config.js";
import { loadSearchableProducts } from "./data.js";
import { buildIndex, loadIndexFile, writeIndexFile } from "./index.js";

async function main(): Promise<void> {
  const products = loadSearchableProducts();
  const existing = loadIndexFile(INDEX_FILE);
  const client = createEmbedClient(REGION);

  let embedded = 0;
  const embed = async (text: string) => {
    embedded += 1;
    return embedText(client, EMBEDDING_MODEL_ID, text, EMBEDDING_DIMENSIONS, true);
  };

  console.log(
    `[embed:catalog] ${products.length} produtos · modelo ${EMBEDDING_MODEL_ID} · dim ${EMBEDDING_DIMENSIONS} · região ${REGION}`,
  );

  const index = await buildIndex(
    products,
    existing,
    embed,
    EMBEDDING_MODEL_ID,
    EMBEDDING_DIMENSIONS,
  );
  writeIndexFile(INDEX_FILE, index);

  const reused = products.length - embedded;
  console.log(
    `[embed:catalog] OK — ${index.count} produtos · ${embedded} (re)embedado(s) · ${reused} reutilizado(s) do índice anterior`,
  );
  console.log(`[embed:catalog] índice local: ${INDEX_FILE}`);

  if (INDEX_BUCKET) {
    const s3 = new S3Client({ region: REGION });
    await s3.send(
      new PutObjectCommand({
        Bucket: INDEX_BUCKET,
        Key: INDEX_KEY,
        Body: readFileSync(INDEX_FILE),
        ContentType: "application/json",
      }),
    );
    console.log(`[embed:catalog] enviado para s3://${INDEX_BUCKET}/${INDEX_KEY}`);
  } else {
    console.log(
      "[embed:catalog] SEARCH_INDEX_BUCKET não definido — defina para enviar ao bucket privado da stack.",
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
