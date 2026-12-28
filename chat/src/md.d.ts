// Declaração de tipo para o loader de texto do esbuild (`.md` → string).
declare module "*.md" {
  const content: string;
  export default content;
}
