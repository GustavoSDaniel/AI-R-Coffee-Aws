/**
 * Wrapper fino sobre o Bedrock `InvokeModel` para embeddings (Titan V2).
 */
import {
  BedrockRuntimeClient,
  InvokeModelCommand,
} from "@aws-sdk/client-bedrock-runtime";

export function createEmbedClient(region: string): BedrockRuntimeClient {
  return new BedrockRuntimeClient({ region });
}

export async function embedText(
  client: BedrockRuntimeClient,
  modelId: string,
  text: string,
  dimensions: number,
  normalizeVectors = true,
): Promise<number[]> {
  const cmd = new InvokeModelCommand({
    modelId,
    contentType: "application/json",
    accept: "application/json",
    body: JSON.stringify({
      inputText: text,
      dimensions,
      normalize: normalizeVectors,
    }),
  });
  const res = await client.send(cmd);
  const payload = JSON.parse(new TextDecoder().decode(res.body)) as {
    embedding?: number[];
  };
  const vector = payload.embedding;
  if (!Array.isArray(vector) || vector.length === 0) {
    throw new Error("Bedrock devolveu um embedding vazio ou inválido.");
  }
  return vector;
}
