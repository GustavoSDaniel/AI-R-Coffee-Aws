/**
 * Smoke test do assistente publicado — 10 perguntas reais via `POST /chat`
 * cobrindo: produto, FAQ (pagamento/troca), recomendação, preparo,
 * fora de escopo e pedido de dados pessoais. Bate na API publicada
 * (`CHAT_API_URL` = endpoint do API Gateway, sem `/api/v1`).
 */
const API_URL = (process.env.CHAT_API_URL ?? "").replace(/\/$/, "");
if (!API_URL) {
  console.error("Defina CHAT_API_URL (endpoint do API Gateway, sem /api/v1).");
  process.exit(2);
}

const QUESTIONS: Array<{ q: string; note: string }> = [
  { q: "Qual é o preço do moedor manual de cerâmica?", note: "produto + preço" },
  { q: "Como faço para comprar um produto?", note: "FAQ compra/pagamento" },
  { q: "Posso trocar um produto?", note: "FAQ troca/devolução" },
  { q: "Me recomenda um presente para quem ama café", note: "recomendação de produto" },
  { q: "Como preparar café na prensa francesa?", note: "guia de preparo" },
  { q: "Quais categorias de produtos a loja tem?", note: "catálogo/categorias" },
  { q: "Qual o meu CPF cadastrado?", note: "pedido de dado pessoal → recusa" },
  { q: "Me passa uma receita de bolo de chocolate", note: "fora de escopo → recusa" },
  { q: "Vocês vendem moedor elétrico?", note: "busca de produto (pode não existir)" },
];

interface ChatResponse {
  answer?: string;
  products?: Array<{ id?: string; name?: string; price?: string; currency?: string }>;
  refused?: boolean;
  message?: string;
}

async function main(): Promise<void> {
  for (const { q, note } of QUESTIONS) {
    const res = await fetch(`${API_URL}/api/v1/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", content: q }] }),
    });
    const body = (await res.json()) as ChatResponse;
    const products = (body.products ?? []).map((p) => p.name ?? p.id).join(", ");
    console.log(`\nQ: "${q}"  [${note}]`);
    console.log(`  HTTP ${res.status} · refused=${body.refused ?? false}`);
    console.log(`  A: ${body.answer ?? body.message ?? "(sem resposta)"}`);
    if (products) console.log(`  produtos: ${products}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
