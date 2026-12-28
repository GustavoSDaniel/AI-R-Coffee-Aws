/**
 * Schema `ProductEnrichment` — validado com Zod (Zod 3).
 *
 * Contrato do JSON que o modelo deve retornar. As regras de NÃO-invenção
 * (grounding) não cabem aqui — são checadas em `grounding.ts`; o schema valida
 * apenas a FORMA e o formato dos campos.
 */
import { z } from "zod";

/** Versão do prompt, gravada no metadado de cada enriquecimento. */
export const PROMPT_VERSION = "1.0.0";

/** Respostas que indicam "não sei" — o modelo deve escolher outra pergunta. */
const RESPOSTA_SENTINELA = /^(null|n\/a|n\/a\.|na|none|sem resposta|-)$/i;

/** O produto tem exatamente 3 perguntas frequentes. */
export const PerguntaFrequenteSchema = z.object({
  pergunta: z.string().min(1, "pergunta não pode ser vazia"),
  resposta: z
    .string()
    .min(1, "resposta não pode ser vazia")
    .refine((v) => !RESPOSTA_SENTINELA.test(v.trim()), {
      message: "resposta não pode ser um valor nulo ('null', 'n/a', '-')",
    }),
});

/**
 * `atributos`: mapa aberto chave → valor. O prompt fixa as chaves permitidas;
 * o valor é uma string factível OU `null` quando a ficha não traz aquele dado.
 */
export const AtributosSchema = z.record(
  z.string(),
  z.union([z.string(), z.null()])
);

export const MetadadosSchema = z.object({
  geradoPorIA: z.literal(true),
  modeloId: z.string().min(1),
  promptVersion: z.string().min(1),
  geradoEm: z.string().min(1), // ISO-8601
});

export const ProductEnrichmentSchema = z.object({
  /** UUID do produto — obrigatório para rastreabilidade/grounding. */
  produtoId: z.string().uuid(),
  /** Resumo curto, no máximo 160 caracteres. */
  resumoCurto: z
    .string()
    .min(1, "resumoCurto obrigatório")
    .max(160, "resumoCurto deve ter no máximo 160 caracteres"),
  /** Dois parágrafos curtos (separados por quebra de linha). */
  descricaoGeo: z.string().min(1, "descricaoGeo obrigatória"),
  usosSugeridos: z.array(z.string().min(1)).min(1, "ao menos 1 uso sugerido"),
  /** Sinônimos/variações de busca em pt-BR (o grounding NÃO checa números aqui). */
  termosDeBusca: z.array(z.string().min(1)).min(1, "ao menos 1 termo de busca"),
  perguntasFrequentes: z
    .array(PerguntaFrequenteSchema)
    .length(3, "devem existir exatamente 3 perguntas frequentes"),
  atributos: AtributosSchema,
  metadados: MetadadosSchema,
});

export type ProductEnrichment = z.infer<typeof ProductEnrichmentSchema>;
export type Metadados = z.infer<typeof MetadadosSchema>;
