/**
 * Verificação de dados pessoais (PII) nos documentos da base RAG.
 *
 * `npm run rag:pii-check` varre `rag-docs/**\/*.md` e falha (exit 1) se
 * encontrar e-mail, telefone BR, CPF, CNPJ, CEP ou padrões de chave/segredo.
 * Os padrões são deliberadamente específicos para não bloquear o build com
 * falso positivo (datas, medidas e preços NÃO disparam).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { RAG_DOCS_DIR } from "./config.js";

export interface PiiRule {
  name: string;
  pattern: RegExp;
}

export const PII_RULES: PiiRule[] = [
  { name: "email", pattern: /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi },
  {
    name: "telefone-br",
    // Exige DDD (2 dígitos) + 8/9 dígitos — evita casar datas/medidas.
    pattern: /(?:\+?55[\s.-]?)?(?:\(?\d{2}\)?[\s.-]?)(?:9\d{4}|\d{4})[\s.-]?\d{4}/g,
  },
  { name: "cpf", pattern: /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g },
  { name: "cnpj", pattern: /\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g },
  { name: "cep", pattern: /\b\d{5}-\d{3}\b/g },
  { name: "chave-stripe", pattern: /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g },
  { name: "webhook-secret", pattern: /\bwhsec_[A-Za-z0-9]{16,}\b/g },
  { name: "chave-aws", pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
];

export interface PiiFinding {
  rule: string;
  match: string;
}

/** Devolve todas as ocorrências de PII em um texto (função pura, testável). */
export function checkText(text: string): PiiFinding[] {
  const findings: PiiFinding[] = [];
  for (const rule of PII_RULES) {
    rule.pattern.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = rule.pattern.exec(text)) !== null) {
      findings.push({ rule: rule.name, match: m[0] });
      if (m.index === rule.pattern.lastIndex) rule.pattern.lastIndex++;
    }
  }
  return findings;
}

export interface DirFinding extends PiiFinding {
  file: string;
  line: number;
}

/** Varre `dir` recursivamente e reporta PII nos arquivos `.md`. */
export function checkDir(dir: string): DirFinding[] {
  const out: DirFinding[] = [];
  const walk = (current: string): void => {
    for (const entry of readdirSync(current)) {
      const full = join(current, entry);
      const st = statSync(full);
      if (st.isDirectory()) {
        walk(full);
      } else if (entry.endsWith(".md")) {
        const text = readFileSync(full, "utf8");
        const rel = relative(dir, full);
        text.split("\n").forEach((line, i) => {
          for (const f of checkText(line)) {
            out.push({ file: rel, line: i + 1, ...f });
          }
        });
      }
    }
  };
  walk(dir);
  return out;
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const findings = checkDir(RAG_DOCS_DIR);
  if (findings.length > 0) {
    for (const f of findings) {
      console.error(`${f.file}:${f.line}: [${f.rule}] "${f.match}"`);
    }
    console.error(
      `❌ ${findings.length} ocorrência(s) de dado pessoal em rag-docs/.`
    );
    process.exit(1);
  }
  console.log("✅ Nenhum dado pessoal encontrado em rag-docs/.");
}
