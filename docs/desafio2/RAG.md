# Desafio 2 — Parte B: RAG (Knowledge Base)

Base de conhecimento do Bedrock sobre a documentação da loja, para que um agente
de IA responda perguntas de clientes com citações fiéis ao que a loja **realmente**
faz — sem inventar política de frete, troca ou prazo.

## Decisões de arquitetura

- **S3 Vectors** (decisão **D1** do `PLANO.md`): KB customer-managed com o índice
  vetorial em S3, em vez de OpenSearch Serverless. Para um catálogo/documentação
  pequenos, o custo e a complexidade do OpenSearch não se justificam.
- **`aws-cdk-lib` 2.278.0 suporta S3 Vectors nativamente** via L1
  `aws-s3vectors` (`CfnVectorBucket` + `CfnIndex`) e
  `CfnKnowledgeBase.StorageConfigurationProperty.s3VectorsConfiguration`
  (`indexArn`). **Não** foi necessário recurso customizado/SDK — confirmado na
  inspeção do tipo e no `cdk synth`.
- **Ponto crítico (causa raiz de um erro de deploy):** o vector store do
  Bedrock **não** é um `AWS::S3::Bucket` comum. É um *vector bucket* do
  serviço `s3vectors`, com ARN `arn:aws:s3vectors:<região>:<conta>:bucket/<nome>`
  (o índice adiciona `/index/<nome>`). Um bucket S3 comum (`arn:aws:s3:::...`)
  não carrega região no ARN e é rejeitado com *"The vector store must be in the
  same region as the knowledge base"* — mesmo estando na região certa. Por isso
  a stack usa `CfnVectorBucket`/`CfnIndex`, e a KB referencia o `indexArn`.
- **Modelo de embeddings**: `amazon.titan-embed-text-v2:0` (multilíngue, 1024
  dims) — o mesmo do índice da busca semântica (decisão **D5**).
- **Chunking**: `FIXED_SIZE` com `maxTokens = 300` e `overlapPercentage = 20`.

### Justificativa do chunking (300 tokens / 20%)

Os documentos são FAQ com títulos curtos e respostas autocontidas. Um chunk de
~300 tokens corresponde a aproximadamente um parágrafo (1 resposta de FAQ), o
que faz cada resposta cair inteira dentro de um chunk — essencial para a citação
ser autocontida. A sobreposição de 20% (~60 tokens) evita que a frase que cruza
a fronteira entre dois chunks seja cortada ao meio, preservando o contexto na
borda sem inflar o número de chunks.

## Documentos (`rag-docs/`)

| Arquivo | Origem |
|---|---|
| `sobre-a-loja.md` | manual (o que a loja faz: login, carrinho, Stripe, e-mail) |
| `compras-e-pagamento.md` | manual (checkout, pagamento via Stripe, idempotência) |
| `entrega-trocas-e-devolucoes.md` | manual — políticas ausentes marcadas `[CONFIRMAR]` |
| `guia-de-cafes-e-preparo.md` | manual — conhecimento geral, sem alegação de marca |
| `catalogo-e-categorias.md` | **gerado** por `npm run rag:catalog` (nunca editar) |

Regras seguidas: descrever só o que o código faz (verificado em
`CheckoutService`, `SecurityConfig`, `SendEmailHandler`, `ConfirmOrderHandler`,
`auth.js`, `cart.js`); onde falta política real, escrever `[CONFIRMAR]` e
perguntar — não inventar; nenhum dado pessoal (sem e-mail, telefone, CPF/CNPJ,
CEP, endereço, nome ou chave).

## PII guardrail (decisão **D6**)

`npm run rag:pii-check` varre `rag-docs/**/*.md` e **falha** (exit 1) se
encontrar e-mail, telefone BR, CPF, CNPJ, CEP ou padrões de chave/segredo
(Stripe, `whsec_`, `AKIA`/`ASIA`). Os padrões são específicos o bastante para
não disparar em datas, medidas e preços. Coberto por testes em
`rag/test/pii-check.test.ts` (inclui varredura dos documentos reais).

## IAM (privilégio mínimo)

A role de serviço da KB assume `bedrock.amazonaws.com` e tem apenas (inline
policies — evita a janela de tempo em que uma `AWS::IAM::Policy` separada ainda
não foi anexada, que causava `AccessDenied ... bedrock:InvokeModel` no deploy):
- `bedrock:InvokeModel` no `arn:aws:bedrock:us-east-1::foundation-model/amazon.titan-embed-text-v2:0`;
- `s3:GetObject`/`ListBucket` no bucket de origem (`rag-docs`);
- `s3vectors:PutVectors`/`GetVectors`/`DeleteVectors`/`QueryVectors`/`GetIndex`
  no ARN do índice (`arn:aws:s3vectors:...:bucket/ai-r-coffee-rag-vectors/index/ai-r-coffee-rag-index`).

O bucket de origem tem `BlockPublicAccess.BLOCK_ALL`, SSE-S3 e `enforceSSL`. O
vector bucket do `s3vectors` é sempre com *Block Public Access* ativado (não
pode ser desabilitado) e usa SSE-S3 por padrão.

## Custos (estimativa mensal)

| Item | Custo |
|---|---|
| Vetores S3 (índice < 1 MB) | ~US$ 0,20/GB/mês → **< US$ 0,01** |
| Embeddings Titan V2 (ingestão de ~5 docs ≈ 3,5 mil tokens) | ~US$ 0,02/1M tokens → **< US$ 0,01** |
| S3 (2 buckets, armazenamento ínfimo) | **< US$ 0,01** |
| **Total** | **muito abaixo de US$ 1/mês** (orçamento: US$ 10/mês) |

## Operação

```bash
# 1) Deploy (cria buckets + KB + data source)
cdk deploy AirCoffee-Rag -c alertEmail=voce@exemplo.com

# 2) Sincronizar (ingestão + acompanhamento) — usa os outputs do deploy
RAG_KB_ID=<KnowledgeBaseId> RAG_DATA_SOURCE_ID=<DataSourceId> npm run rag:sync

# 3) Smoke (5 perguntas via Retrieve, com trechos + scores)
RAG_KB_ID=<KnowledgeBaseId> npm run rag:smoke
```

Permissões do usuário que roda `rag:sync`/`rag:smoke` (fora do CDK, via perfil):
`bedrock:StartIngestionJob` e `bedrock:GetIngestionJob` (sync) e `bedrock:Retrieve`
(smoke) sobre a KB.

## Ordem de destruição

`removalPolicy DESTROY` + `autoDeleteObjects` no bucket de origem e no vector
bucket/índice. O CloudFormation garante a ordem pelas dependências:
**DataSource → KnowledgeBase → Index → VectorBucket → bucket de origem**.
Atenção a duas regras do `s3vectors`: só é possível apagar **vector bucket
vazio**, e o índice vetorial precisa ser removido (ou esvaziado) antes do bucket.
O `rag-docs` (bucket de origem, S3 comum) é esvaziado por último. Nunca apague
os buckets manualmente antes da KB.

## Limitação (análoga ao GEO e à busca)

Os documentos — inclusive o `catalogo-e-categorias.md` — são um **retrato**:
quando o catálogo mudar, rode `npm run rag:catalog` e depois `npm run rag:sync`
para reembedar. Regeneração automática via DynamoDB Streams fica como trabalho
futuro (mesma nota do `GEO.md`).
