/**
 * Wrapper fino sobre o Bedrock Converse API (chat), com medição de uso/tokens.
 */
import {
  BedrockRuntimeClient,
  ConverseCommand,
} from "@aws-sdk/client-bedrock-runtime";
import type { ChatResult } from "./types.js";

export interface ConverseParams {
  modelId: string;
  system: string;
  user: string;
  temperature?: number;
  maxTokens?: number;
}

export function createClient(region: string): BedrockRuntimeClient {
  // Usa a cadeia default de credenciais (inclui AWS_PROFILE / SSO).
  return new BedrockRuntimeClient({ region });
}

export async function converse(
  client: BedrockRuntimeClient,
  p: ConverseParams
): Promise<ChatResult> {
  const started = Date.now();
  const cmd = new ConverseCommand({
    modelId: p.modelId,
    system: [{ text: p.system }],
    messages: [{ role: "user", content: [{ text: p.user }] }],
    inferenceConfig: {
      temperature: p.temperature ?? 0.2,
      maxTokens: p.maxTokens ?? 1024,
    },
  });
  const res = await client.send(cmd);
  const text =
    res.output?.message?.content?.map((c) => c.text ?? "").join("") ?? "";
  return {
    text,
    inputTokens: res.usage?.inputTokens ?? 0,
    outputTokens: res.usage?.outputTokens ?? 0,
    latencyMs: Date.now() - started,
  };
}
