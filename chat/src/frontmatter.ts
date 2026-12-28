/**
 * Remove o front matter YAML de um arquivo Markdown.
 *
 * Mantido em módulo próprio (sem import de `.md`) para que os testes rodem sob
 * `tsx`, que não conhece o loader de texto do esbuild usado no bundle da Lambda.
 */

export function stripFrontMatter(md: string): string {
  const match = /^---\s*\n[\s\S]*?\n---\s*\n?/.exec(md);
  return match ? md.slice(match[0].length).trim() : md.trim();
}
