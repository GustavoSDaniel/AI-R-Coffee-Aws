/**
 * Grounding check (anti-alucinação): garante que todo número e todo atributo
 * factual presente na saída do modelo existe na ficha técnica do produto
 * (a ÚNICA fonte de verdade).
 *
 * Regras:
 *  - Números em `resumoCurto`, `descricaoGeo`, `usosSugeridos` e
 *    `perguntasFrequentes` devem coincidir (numericamente) com algum número da
 *    ficha (nome, descrição, categoria ou preço). `termosDeBusca` é isento
 *    (são sinônimos/variedades de busca).
 *  - `atributos` com valor não-nulo devem ser fundamentados: o valor (string)
 *    aparece na ficha, ou todo número do valor está na ficha.
 *  - `quantity` (placeholder 999999 do seed) é EXCLUÍDO da fonte — não é um
 *    dado factual e não pode ser citado.
 */
import type { ProductSource } from "./types.js";
import type { ProductEnrichment } from "./schema.js";

export interface GroundingFinding {
  /** Campo onde a divergência foi encontrada (ex.: "descricaoGeo", "atributos.peso"). */
  field: string;
  /** Token/número ofensivo, como apareceu na saída. */
  token: string;
  /** Motivo legível. */
  reason: string;
}

export interface GroundingResult {
  grounded: boolean;
  findings: GroundingFinding[];
}

function stripAccents(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

/** Normaliza para comparação: minúsculas, sem acento, espaços colapsados. */
export function normalize(s: string): string {
  return stripAccents(s.toLowerCase()).replace(/\s+/g, " ").trim();
}

const NUM_RE = /\d+(?:[.,]\d+)?/g;

interface NumToken {
  raw: string;
  value: number;
}

function parseNum(raw: string): number {
  return Number.parseFloat(raw.replace(",", "."));
}

function extractNumbers(text: string): NumToken[] {
  const out: NumToken[] = [];
  for (const m of text.match(NUM_RE) ?? []) {
    out.push({ raw: m, value: parseNum(m) });
  }
  return out;
}

/**
 * Números permitidos da ficha: nome + descrição + categoria + preço.
 * `quantity` (999999) é intencionalmente excluído.
 */
function sourceNumbers(source: ProductSource): NumToken[] {
  const text = [source.name, source.description, source.categoryName].join(" ");
  return extractNumbers(text).concat([
    { raw: source.price, value: parseNum(source.price) },
  ]);
}

function numberGrounded(value: number, allowed: NumToken[]): boolean {
  return allowed.some((t) => Math.abs(t.value - value) < 1e-9);
}

const CONNECTORS = new Set([
  "e",
  "de",
  "da",
  "do",
  "das",
  "dos",
  "com",
  "em",
  "a",
  "o",
  "para",
  "sem",
  "ou",
  "na",
  "no",
  "por",
  "pelo",
  "pela",
]);

/**
 * Divide um valor multi-parte em palavras de conteúdo (descarta conectores e
 * tokens curtos). Fundamenta atributos como "Madeira nobre e inox flat", em que
 * cada parte está na ficha mas a concatenação não é contígua.
 */
function contentWords(vNorm: string): string[] {
  return vNorm
    .split(/[\s/&+,;-]+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2 && !CONNECTORS.has(w));
}

export function checkGrounding(
  source: ProductSource,
  enr: ProductEnrichment
): GroundingResult {
  const findings: GroundingFinding[] = [];
  const allowed = sourceNumbers(source);
  const sourceNorm = normalize(
    [source.name, source.description, source.categoryName, source.unitMeasure].join(
      " "
    )
  );
  const priceNorm = normalize(source.price);

  // 1) Números em campos de texto.
  const textFields: Array<[string, string]> = [
    ["resumoCurto", enr.resumoCurto],
    ["descricaoGeo", enr.descricaoGeo],
    ["usosSugeridos", enr.usosSugeridos.join(" ")],
    [
      "perguntasFrequentes",
      enr.perguntasFrequentes
        .map((p) => `${p.pergunta} ${p.resposta}`)
        .join(" "),
    ],
  ];
  for (const [field, text] of textFields) {
    for (const t of extractNumbers(text)) {
      if (!numberGrounded(t.value, allowed)) {
        findings.push({
          field,
          token: t.raw,
          reason: `número "${t.raw}" não existe na ficha técnica`,
        });
      }
    }
  }

  // 2) Atributos factuais (valor não-nulo deve estar na ficha).
  for (const [key, value] of Object.entries(enr.atributos)) {
    if (value === null) continue;
    const vNorm = normalize(value);
    const vNums = extractNumbers(value);

    const stringGrounded =
      vNorm.length > 0 && (sourceNorm.includes(vNorm) || vNorm === priceNorm);
    const allNumsGrounded =
      vNums.length > 0 && vNums.every((t) => numberGrounded(t.value, allowed));
    const words = contentWords(vNorm);
    const wordsGrounded =
      words.length > 0 && words.every((w) => sourceNorm.includes(w));

    if (!stringGrounded && !allNumsGrounded && !wordsGrounded) {
      findings.push({
        field: `atributos.${key}`,
        token: value,
        reason: `atributo factual "${value}" não existe na ficha técnica`,
      });
    }
  }

  return { grounded: findings.length === 0, findings };
}
