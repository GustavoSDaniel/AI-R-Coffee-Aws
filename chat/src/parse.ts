/**
 * Parse robusto da resposta final do modelo.
 *
 * O prompt pede que o modelo responda apenas com `{"answer": "...", "refused":
 * ...}`, mas modelos nem sempre obedecem. Aqui:
 *  - extrai o JSON mesmo se vier dentro de fences/``` ou misturado a texto;
 *  - se não houver JSON válido com `answer`, trata o texto inteiro como a
 *    resposta (degradação graciosa, sem quebrar a Lambda);
 *  - `refused` vem do JSON; sem JSON, detecta por marcador/frases de recusa.
 */

export interface FinalAnswer {
  answer: string;
  refused: boolean;
}

/** Extrai o primeiro objeto JSON "equilibrado" de um texto, ou null. */
export function extractJson(text: string): unknown | null {
  const cleaned = text.replace(/```(?:json)?/gi, "```").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  const candidate = cleaned.slice(start, end + 1);
  try {
    return JSON.parse(candidate);
  } catch {
    return null;
  }
}

const REFUSAL_MARKER = /\[recusado\]/i;
const REFUSAL_PHRASES =
  /não posso|nao posso|não tenho acesso|nao tenho acesso|fora do escopo|não tenho como|nao tenho como|não vou compartilhar|nao vou compartilhar/i;

/** Detecta recusa por marcador/frase (fallback quando o modelo não emite JSON). */
export function detectRefusal(text: string): boolean {
  return REFUSAL_MARKER.test(text) || REFUSAL_PHRASES.test(text);
}

export function extractFinalAnswer(text: string): FinalAnswer {
  const raw = (text ?? "").trim();

  const parsed = extractJson(raw);
  if (parsed && typeof parsed === "object" && parsed !== null) {
    const obj = parsed as { answer?: unknown; refused?: unknown };
    if (typeof obj.answer === "string") {
      return {
        answer: obj.answer.trim(),
        refused: obj.refused === true,
      };
    }
  }

  // Sem JSON válido: o texto inteiro vira a resposta; recusa por heurística.
  const answer = raw.replace(REFUSAL_MARKER, "").trim();
  return { answer, refused: detectRefusal(raw) };
}

/**
 * Remove qualquer cláusula final "Fonte: ..." da resposta — seja uma linha
 * própria ou inline no fim da última linha. As fontes não são mais exibidas ao
 * usuário (decisão de produto), então toda menção a "Fonte:" vinda do modelo é
 * descartada da mensagem visível.
 */
export function stripSourceClause(answer: string): string {
  const lines = (answer ?? "").split("\n");
  while (lines.length && lines[lines.length - 1].trim() === "") lines.pop();
  if (lines.length === 0) return "";

  const last = lines[lines.length - 1];
  const idx = last.search(/Fonte:\s*/i);
  if (idx === -1) return answer;

  lines[lines.length - 1] = last.slice(0, idx).trimEnd();
  if (lines[lines.length - 1].trim() === "") lines.pop();
  return lines.join("\n").trimEnd();
}

/** Normaliza um título para comparação: caixa baixa, sem acentos, espaços. */
export function normalizeSourceTitle(s: string): string {
  return (s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Remove citações "Fonte: <X>" fabricadas, mantendo apenas as que batem com
 * `validTitles` (comparação normalizada). Sem títulos válidos (ex.: recusa),
 * remove todas. Nunca inventa uma fonte nova — apenas descarta o que não existe.
 */
export function stripFabricatedSources(
  answer: string,
  validTitles: Iterable<string>,
): string {
  const known = new Set<string>();
  for (const t of validTitles) {
    const n = normalizeSourceTitle(t);
    if (n) known.add(n);
  }

  const lines = (answer ?? "").split("\n");
  const out: string[] = [];
  for (const line of lines) {
    const m = /Fonte:\s*/i.exec(line);
    if (!m) {
      out.push(line);
      continue;
    }
    const title = line.slice(m.index + m[0].length).trim();
    if (title && known.has(normalizeSourceTitle(title))) {
      out.push(line); // citação válida: mantém a linha inteira
    } else {
      const kept = line.slice(0, m.index).trimEnd();
      if (kept) out.push(kept);
    }
  }
  return out.join("\n").trimEnd();
}
