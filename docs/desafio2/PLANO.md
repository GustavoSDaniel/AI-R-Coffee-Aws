# Desafio 2 — Plano de implementação (IA no catálogo e na busca)

> Estado do repositório levantado em leitura (modo leitura) antes de qualquer código.
> Este documento **não contém código de produto** — apenas arquitetura, decisões, riscos e ordem de execução.

---

## 0. Diagnóstico do estado atual (leitura do repositório)

| Área | Situação atual |
|---|---|
| **Stacks CDK** (`infra/lib/`) | 5 stacks: `frontend-stack`, `identity-stack`, `database-stack`, `api-stack`, `events-stack`. Orquestradas em `infra/bin/infra.ts`. Deploy é destrutivo/real (conta AWS). |
| **Modelo de dados** (`database-stack.ts` + `api-stack.ts seedData()`) | DynamoDB **single-table** `ai-r-coffee` (on-demand, `PK`/`SK` + GSI1 invertido). Entidades: `CATEGORY`, `PRODUCT`, `USER`, `ORDER`, `ORDER_ITEM`. Produto: `PK=CAT#<categoryId>`, `SK=PROD#<id>`, `GSI1PK=PROD#<id>`. |
| **Catálogo / seeds** | 3 categorias + **25 produtos** semeados via `Custom::SeedDynamoDb` (`BatchWriteItem`, idempotente). Campos do produto: `id, name, description, quantity, unitMeasure, price, imageUrl, categoryId, active, createdAt, updatedAt`. Espelho em `frontend/products.json` (fallback). |
| **Rotas da API** (`ProductController` etc.) | `/api/v1/products` (cria/list/ativa/desativa), `/search?name=` (resumo), `/categories`, `/checkout/session`, `/orders/{id}`, `/users`, `/webhook/stripe`. Segurança: JWT Cognito (Spring Security). |
| **Busca atual** | **Só por nome**, sem semântica: frontend filtra em memória (`app.js renderGrid`, `Utils.normalize` + `includes`) + sugestões via `GET /products/search?name=` que faz `Scan` + `contains` no nome (`ProductRepository.searchActiveByName`). |
| **Carregamento do catálogo** | `app.js` → `Api.getAllActiveProducts()` (`js/api.js`): mescla `/products/active` (paginado, API) com `products.json` (fallback local), dedup por `id`. |
| **GEO existente** | JSON-LD `Product`+`Offer` em 25 páginas estáticas `produto/*.html` (rastreável em `docs/rastreabilidade-jsonld.md`); `robots.txt` (libera `OAI-SearchBot`, `Claude-SearchBot`, `PerplexityBot`; bloqueia `GPTBot`/`ClaudeBot`/treinamento; fecha `/checkout/`); `sitemap.xml` (25 URLs + home); meta Open Graph/Twitter no `index.html`. **Não há** `llms.txt` nem manifest web (o termo "manifesto UCP" não foi encontrado no repo — tratar como *pendência a confirmar*). |
| **Testes** | Backend Spring (JUnit+Mockito: serviços, controller do webhook, repository); `order-consumers` (JUnit5+Mockito); CDK (`infra/test/*.test.ts`, Jest com `Template.hasResourceProperties`); frontend (Jest: `api.test.js`, `checkout-status.test.js`). |
| **Budget/alarmes/throttling** | Budget `AWS Budgets` **US$ 10/mês** (COST/MONTHLY, alertas 50/80/100%). 2 alarmes de DLQ (~US$ 0,10/mês cada). Throttle no API Gateway: stage `$default` 20 req/s (burst 40) + rotas `checkout/orders` 5 req/s (burst 10). Webhook herda o padrão do stage. |

**Implicação central para o Desafio 2:** o orçamento é de US$ 10/mês e a arquitetura é deliberadamente *low-cost* (sem VPC, sem NAT, sem OpenSearch). Qualquer componente novo precisa caber nesse teto — isso domina as decisões D1 e D4.

---

## 1. Arquitetura-alvo (diagrama Mermaid)

```mermaid
flowchart LR
  subgraph Client["Cliente — S3 + CloudFront (existente)"]
    FE["Frontend Vanilla JS<br/>vitrine + busca + <b>chat widget</b>"]
  end

  subgraph GW["API Gateway HTTP (existente, estágio \$default)"]
    R1["/{proxy+} → API (existente)"]
    R2["GET /api/v1/search → Lambda busca"]
    R3["POST /api/v1/assistant → Lambda assistente"]
  end

  subgraph Core["Backend existente"]
    API["Lambda API — Spring Boot<br/>catálogo · checkout · webhook"]
    DDB[("DynamoDB<br/>ai-r-coffee<br/>single-table")]
  end

  subgraph AI["Novo — Desafio 2 (TypeScript, sem VPC)"]
    ENRICH["Lambda enrich-catalog<br/>(enriquecimento via Bedrock)"]
    SEARCH["Lambda semantic-search<br/>(cosseno em memória)"]
    ASSISTANT["Lambda assistant<br/>(RAG + Converse + tool use)"]
    S3KB[("S3 — bucket do RAG<br/>FAQ (4–5 arquivos)<br/>+ índice de vetores")]
    BR[("Amazon Bedrock<br/>Converse · Embeddings<br/>· Guardrail (PII)")]
  end

  FE --> R2 --> SEARCH
  FE --> R3 --> ASSISTANT
  SEARCH --> S3KB
  SEARCH --> BR
  ASSISTANT --> S3KB
  ASSISTANT --> BR
  ASSISTANT --> DDB
  ENRICH --> BR
  ENRICH --> DDB
  ENRICH --> S3KB
  DDB <--> API
  R1 --> API
```

**Fluxos novos:**

1. **Enriquecimento (GEO)** — `enrich-catalog` (batch, disparado no deploy ou manualmente) lê os 25 produtos, chama Bedrock `Converse` para gerar *SEO title/description*, atributos, FAQ por produto, palavras-chave e `alt-text`; grava os campos novos de volta no DynamoDB (itens `PRODUCT`) e **regenera** os artefatos GEO (`llms.txt`, JSON-LD enriquecido).
2. **Busca semântica** — `semantic-search` mantém um **índice de vetores em S3** (embeddings dos 25 produtos + FAQ). A cada consulta, calcula o embedding da query, faz **cosseno em memória** e devolve os top-K com `id`, `name`, `score`.
3. **Assistente RAG** — `assistant` recebe a mensagem, recupera trechos relevantes do bucket S3 (FAQs), monta o prompt com contexto e chama `Converse` (com *tool use* para consultar catálogo/estoque quando preciso), aplica **Guardrail de PII** e devolve a resposta.

Os três componentes novos são **Lambdas TypeScript** expostos por **novas rotas no mesmo API Gateway HTTP** (mesma origem do CloudFront; CORS já resolvido), criados numa **6ª stack `ai-stack.ts`**.

---

## 2. Tabela de decisões

> Estimativas de custo marcadas com **≈** são de ordem de grandeza e **devem ser confirmadas em P1** na documentação oficial (a consulta ao vivo de preços ficou indisponível durante a redação deste plano — ver §5).

| ID | Decisão | Alternativas | Recomendação | Estimativa de custo |
|---|---|---|---|---|
| **D1** | Knowledge Base (RAG) | **(a)** Customer-managed com **S3 Vectors** — (b) Managed KB (OpenSearch Serverless/Aurora) | **(a) S3 Vectors** | (a) ≈ **US$ 0/mês** (S3 + embeddings ~US$ 0,02/1M tokens). (b) ≈ **US$ 350/mês** só de OCU mínimo (2 OCU × ~US$ 0,24/h) — estoura o budget de US$ 10. |
| **D2** | "Agente" | **(a)** Lambda + **Converse** com *tool use* — (b) **AgentCore** — (c) Agents **Classic** | **(a) Lambda + Converse** | (a) só inferência do modelo + invocações Lambda ≈ **US$ 0 fixo**. (b) custo variável + complexidade desnecessária. (c) **indisponível** (fechado a novos clientes desde 30/07/2026). |
| **D3** | Linguagem das Lambdas novas | **(a)** TypeScript — (b) Java | **(a) TypeScript** | Neutro em custo; TS ganha em cold start menor, SDK Bedrock com streaming e mesmo idioma do frontend/CDK. |
| **D4** | Vetores da busca semântica | **(a)** Cosseno **em memória** sobre índice em S3 — (b) **S3 Vectors** (via KB Retrieve) | **(a) cosseno em memória** | (a) ≈ **US$ 0** (índice < 100 KB para 25 produtos). (b) adiciona acoplamento ao KB sem benefício nessa escala. |
| **D5** | Modelos (chat + embeddings) | Titan / Cohere (embeddings) · Nova / Claude (chat) | **Escolher em P1** por disponibilidade real | Inferência sob demanda; embeddings ≈ US$ 0,02/1M tokens. Default sugerido: **Titan Text Embeddings V2** + **Nova (Micro/Lite/Pro)**; subir para **Claude Haiku/Sonnet** se qualidade exigir. |
| **D6** | Guardrail de PII (Bedrock) | **(a)** Sim — (b) Não | **(a) Sim** (se preço confirmado) | ≈ **US$ 0,30 / 1.000 unidades de texto** → centavos no volume de demonstração. |

---

## 3. Riscos

| # | Risco | Prob. | Impacto | Mitigação |
|---|---|---|---|---|
| 1 | **Orçamento estourado** por OpenSearch Serverless (D1) | Alta (se (b)) | Alto | Usar S3 Vectors / cosseno em memória (D1/D4). Monitorar o Budget de US$ 10 já existente. |
| 2 | **Modelos/features não disponíveis na região** (Bedrock, S3 Vectors, Nova/Titan) | Média | Alto | P1 valida `us-east-1` e habilita acesso aos modelos antes de codar; D5 escolhe pela disponibilidade real. |
| 3 | **Agents Classic indisponível** (fechado desde 30/07/2026) | Certa | — | Não usar Classic; Lambda + Converse cobre o caso (D2). Confirmar na conta em P1. |
| 4 | **Alucinação / recomendação errada** no assistente | Média | Médio | Grounding com RAG (FAQ+cátalogo), prompt restrito ao domínio da loja, guardrail (D6). |
| 5 | **Vazamento de PII** no chat público | Baixa | Alto | Guardrail de PII + base RAG sem dados pessoais (requisito do enunciado). |
| 6 | **Timeout do HTTP API (29 s)** em respostas longas de chat | Média | Médio | Chat **não-streaming** com resposta curta; ou stream via WebSocket (fase futura). |
| 7 | **Cold start** das Lambdas TS novas | Média | Baixo | Bundles enxutos, memória baixa, modelos de embedding com cache; reusar padrão de retry do `api.js`. |
| 8 | **Custo/deriva do índice de vetores** em cada deploy | Baixa | Baixo | Regenerar embeddings só quando o catálogo mudar; cachear índice em S3. |
| 9 | **GEO incompleto** (agentes não acham a loja) | Média | Médio | `llms.txt` + JSON-LD enriquecido + manter `robots.txt` liberando rastreadores de IA. |

---

## 4. Ordem de execução (P1 → P9)

| Fase | Entrega | Depende de |
|---|---|---|
| **P1** | Validar disponibilidade Bedrock (região, modelos, S3 Vectors), habilitar acesso, confirmar preços oficiais (D1/D6) e **fechar D5** (modelos). Confirmar indisponibilidade do Agents Classic na conta (D2). | — |
| **P2** | Criar **base RAG**: bucket S3 com **4–5 arquivos FAQ** (sem dados pessoais) — frete, trocas, pagamento, origem dos grãos, preparo. | P1 |
| **P3** | **Lambda `enrich-catalog` (TS)**: enriquecer os 25 produtos via Bedrock e gravar campos novos no DynamoDB + **regenerar GEO** (`llms.txt`, JSON-LD enriquecido). | P1, modelo de dados |
| **P4** | **Índice de vetores em S3**: embeddings dos produtos + FAQ (Bedrock Embeddings) gravados em JSON no bucket. | P3 |
| **P5** | **Lambda `semantic-search` (TS)** + rota `GET /api/v1/search` + integrar caixa de busca semântica no frontend. | P4 |
| **P6** | **Lambda `assistant` (TS)** com RAG (S3 Vectors) + `Converse` com *tool use* + **Guardrail PII** + rota `POST /api/v1/assistant` + **chat widget** no e-commerce. | P4, D6 |
| **P7** | **GEO**: `llms.txt`, JSON-LD enriquecido, conferir `robots.txt`/`sitemap` — catálogo "achável" por agentes de IA. | P3 |
| **P8** | **Testes** (unit TS, CDK `ai-stack.test.ts`, frontend) + **README** explicando chatbot e busca semântica, com o **prompt do agente**. | P3–P7 |
| **P9** | **Deploy** (`cdk deploy`, com confirmação) + **vídeo de 5 min** + **relatório de avaliação** da solução. | P8 |

---

## 5. Nota sobre a consulta de preços

A instrução pedia para consultar os preços atuais na documentação oficial (D1, D6) e a disponibilidade do Agents Classic na conta (D2). A ferramenta de busca web ficou **indisponível durante a redação** (falha temporária de infraestrutura, não do repositório). Os valores na §2 são **estimativas de ordem de grandeza** a partir do conhecimento corrente e **serão confirmados em P1** na documentação oficial da AWS. O fato decisivo de D2 (Agents Classic fechado a novos clientes desde 30/07/2026) já consta no enunciado e foi incorporado à recomendação.
