/**
 * Caminhos e configuração central do módulo RAG (Desafio 2, Parte B).
 *
 * Os caminhos são resolvidos a partir de `import.meta.url` (independentes do
 * diretório de trabalho). Os identificadores da Knowledge Base e do Data Source
 * são injetados por variáveis de ambiente — o `cdk deploy` os imprime como
 * outputs (KnowledgeBaseId / DataSourceId) para colar ao rodar `rag:sync` e
 * `rag:smoke`.
 */
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const SRC_DIR = dirname(fileURLToPath(import.meta.url));
/** Raiz do repositório. */
export const ROOT_DIR = resolve(SRC_DIR, "../..");
/** Diretório dos documentos Markdown da base de conhecimento. */
export const RAG_DOCS_DIR = resolve(ROOT_DIR, "rag-docs");
/** Arquivo de catálogo gerado por script (nunca editado manualmente). */
export const CATALOG_DOC_FILE = resolve(RAG_DOCS_DIR, "catalogo-e-categorias.md");

/** Região do projeto (us-east-1). */
export const REGION = process.env.AWS_REGION ?? "us-east-1";

/** ID da Knowledge Base (output `KnowledgeBaseId` do `cdk deploy`). */
export const KB_ID = process.env.RAG_KB_ID ?? "";

/** ID do Data Source (output `DataSourceId` do `cdk deploy`). */
export const DATA_SOURCE_ID = process.env.RAG_DATA_SOURCE_ID ?? "";
