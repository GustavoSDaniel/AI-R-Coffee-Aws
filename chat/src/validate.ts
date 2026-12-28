/**
 * Validação da entrada do `POST /chat`.
 *
 * Regras (espec. item 3): servidor SEM estado — o cliente envia as últimas
 * mensagens (máx. 6); cada mensagem até 500 caracteres; roles `user`/`assistant`;
 * a última precisa ser `user` (a pergunta atual). Caracteres de controle são
 * removidos (nunca repassados ao modelo).
 */
import { MAX_ASSISTANT_CHARS, MAX_MESSAGE_CHARS, MAX_MESSAGES } from "./config.js";
import type { HistoryMessage } from "./agent.js";

export type ChatInput =
  | { ok: true; messages: HistoryMessage[] }
  | { ok: false; error: string };

// Remove caracteres de controle (exceto \n, que o cliente pode mandar) e \u00A0.
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u00A0]/g;

export function sanitize(text: string): string {
  return (text ?? "").replace(CONTROL, "").replace(/\s+/g, " ").trim();
}

export function validateChatInput(body: unknown): ChatInput {
  if (body == null || typeof body !== "object") {
    return { ok: false, error: "Corpo inválido: esperado um objeto JSON." };
  }

  const rawMessages = (body as { messages?: unknown }).messages;
  if (!Array.isArray(rawMessages)) {
    return { ok: false, error: "Campo 'messages' ausente ou inválido." };
  }
  if (rawMessages.length === 0) {
    return { ok: false, error: "Envie pelo menos uma mensagem." };
  }
  if (rawMessages.length > MAX_MESSAGES) {
    return { ok: false, error: `No máximo ${MAX_MESSAGES} mensagens por vez.` };
  }

  const messages: HistoryMessage[] = [];
  for (const raw of rawMessages) {
    if (raw == null || typeof raw !== "object") {
      return { ok: false, error: "Cada mensagem deve ser um objeto." };
    }
    const role = (raw as { role?: unknown }).role;
    if (role !== "user" && role !== "assistant") {
      return { ok: false, error: "Role inválida (use 'user' ou 'assistant')." };
    }
    const content = sanitize(String((raw as { content?: unknown }).content ?? ""));
    if (!content) {
      return { ok: false, error: "Mensagem vazia." };
    }
    // Só a entrada do usuário tem o teto de 500 caracteres. As mensagens
    // `assistant` do histórico são as NOSSAS próprias respostas (já limitadas
    // por MAX_OUTPUT_TOKENS); rejeitá-las aqui quebraria a 2ª pergunta da
    // conversa sempre que a 1ª resposta passasse de 500 caracteres.
    const maxChars = role === "user" ? MAX_MESSAGE_CHARS : MAX_ASSISTANT_CHARS;
    if (content.length > maxChars) {
      return {
        ok: false,
        error:
          role === "user"
            ? `Cada mensagem tem no máximo ${MAX_MESSAGE_CHARS} caracteres.`
            : "Histórico de mensagens muito longo.",
      };
    }
    messages.push({ role, content });
  }

  if (messages[messages.length - 1].role !== "user") {
    return { ok: false, error: "A última mensagem precisa ser do usuário." };
  }

  return { ok: true, messages };
}
