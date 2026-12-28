/**
 * Carrega o prompt do agente de `prompts/agente-sistema.md` (versionado). O
 * esbuild embute o arquivo no bundle via loader de texto (`.md` → `text`);
 * aqui removemos o front matter (metadados `title`/`revisao`) para o modelo
 * receber apenas o texto do prompt.
 */
import rawPrompt from "../../prompts/agente-sistema.md";
import { stripFrontMatter } from "./frontmatter.js";

export const SYSTEM_PROMPT = stripFrontMatter(rawPrompt);
