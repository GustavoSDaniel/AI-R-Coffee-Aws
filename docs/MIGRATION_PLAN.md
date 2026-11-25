# Plano de Migração — AI/R Coffee para AWS Serverless

> **Desafio 1 — Commerce Serverless na AWS** · Bootcamp AI/R · Trilha Commerce
>
> Objetivo: publicar a loja headless na AWS com **back-end serverless**, **orientado a eventos** e **infraestrutura como código (CDK)**.

---

## Sumário

1. [Contexto e objetivo](#1-contexto-e-objetivo)
2. [Análise da arquitetura atual](#2-análise-da-arquitetura-atual)
3. [Requisitos obrigatórios do desafio](#3-requisitos-obrigatórios-do-desafio)
4. [Decisões de arquitetura](#4-decisões-de-arquitetura)
5. [Serviços AWS e responsabilidades](#5-serviços-aws-e-responsabilidades)
6. [Arquitetura orientada a eventos](#6-arquitetura-orientada-a-eventos)
7. [Modelo de dados DynamoDB (single-table)](#7-modelo-de-dados-dynamodb-single-table)
8. [Planejamento da infraestrutura com AWS CDK](#8-planejamento-da-infraestrutura-com-aws-cdk)
9. [Etapas de implementação e publicação](#9-etapas-de-implementação-e-publicação)
10. [Armadilhas de custo e segurança](#10-armadilhas-de-custo-e-segurança)
11. [Pontos em aberto](#11-pontos-em-aberto)
12. [Checklist dos entregáveis](#12-checklist-dos-entregáveis)

---

## 1. Contexto e objetivo

O projeto atual é um e-commerce **headless** de café, acessórios e brindes, publicado hoje em **Vercel** (frontend) + **Oracle Cloud/VPS** (backend). O desafio exige re-publicar essa loja na **AWS**, migrando de um monólito em container para uma arquitetura **serverless** e **orientada a eventos**, com toda a infraestrutura definida em **AWS CDK**.

Restrições relevantes:

- Conta AWS com **crédito de ~US$ 20**, sem garantia de *free tier* — o custo "de ficar parado" é o critério dominante.
- O desafio é **individual** e exige quatro entregáveis (repositório, URL pública, diagrama e README).

---

## 2. Análise da arquitetura atual

### 2.1 O que já existe (e funciona)

| Camada | Tecnologia | Local atual |
|---|---|---|
| **Frontend (headless)** | HTML/CSS/Vanilla JS, carrinho em `localStorage`, auth via `keycloak-js` (OIDC + PKCE) | Vercel |
| **Backend (BFF)** | Spring Boot 4.1.1 · Java 21 · JPA/Hibernate · Flyway · PostgreSQL | Oracle Cloud (Docker + Nginx) |
| **Identidade** | Keycloak (emissor JWT) | Oracle Cloud |
| **Pagamento** | Stripe (Checkout Sessions) | via backend |
| **Infra** | Nginx (TLS + rate limit) + docker-compose | Oracle Cloud |

### 2.2 Principais lacunas (precisam ser construídas)

1. **Não há persistência de pedidos.** O `CheckoutService` apenas cria a *Checkout Session* do Stripe e devolve a URL. Não existem tabelas `orders`/`order_items` nem **webhook** de confirmação.
2. **Não há decremento de estoque.** O `quantity` é validado, mas nunca baixado após o pagamento.
3. **Página de sucesso insegura.** `checkout/sucesso.html` só lê o `session_id` da URL e limpa o carrinho — **não confirma** a aprovação do pagamento.
4. **IDs inconsistentes.** O fallback `frontend/products.json` usa IDs `"1"`, `"2"`… enquanto o backend usa `UUID`. Um item vindo do fallback jamais seria encontrado no checkout.
5. **Acoplamento ao Keycloak.** A extração de roles (`SecurityConfig`) é específica do formato de JWT do Keycloak (`realm_access.roles`, `resource_access.*.roles`).

### 2.3 O que é reaproveitável

- **Domínio e regras de negócio**: `ProductService`, `CategoryService`, `UserService`, validações.
- **DTOs, enums, mappers e tratamento de erros** (RFC 7807) — a camada de contrato é portável.
- **Frontend quase intacto**: só muda o `js/config.js` (URLs) e, opcionalmente, o fallback.
- **Migrações Flyway** servem de referência para o modelo de dados do DynamoDB.

---

## 3. Requisitos obrigatórios do desafio

| # | Requisito | Interpretação para este plano |
|---|---|---|
| R1 | Publicar a loja headless na AWS | Frontend + backend acessíveis publicamente |
| R2 | Back-end **serverless** | Sem EC2/VPS/instâncias fixas; usar Lambda, API Gateway, DynamoDB, etc. |
| R3 | Back-end **orientado a eventos** | Comunicação assíncrona (não só HTTP síncrono) |
| R4 | Infraestrutura como código via **CDK** | Todo provisionamento em AWS CDK |
| R5 | Repositório GitHub | Código-fonte do projeto |
| R6 | URL pública da loja | Acessível publicamente |
| R7 | Diagrama de arquitetura | Componentes e como se comunicam |
| R8 | README | Compreensão + como executar/implantar |

> O desafio **não exige** migrar o Stripe nem manter o Keycloak — essas são decisões de arquitetura que justificamos na próxima seção.

---

## 4. Decisões de arquitetura

### 4.1 Computação — **Java + Spring Boot com AWS Lambda + SnapStart** ✅ (confirmado)

- **Mantém o ecossistema Java/Spring Boot** existente, reduzindo a reescrita da lógica de negócio.
- **SnapStart** mitiga o *cold start* (estado da JVM é serializado e restaurado).
- **Bônus com DynamoDB**: o SnapStart com Spring Boot tem um problema conhecido com *pool* de conexões JDBC (conexões ficam *stale* após o descongelamento). Ao trocar JPA por DynamoDB, **não há pool de conexão** — esse risco desaparece.

Adaptação necessária:

| Camada | Destino |
|---|---|
| Controllers / DTOs / Security | Mantidos via `aws-serverless-java-container` |
| Services / regras de negócio | Mantidos (validação, ativação, checkout) |
| Repositories (JPA) | **Substituídos** pelo DynamoDB Enhanced Client (AWS SDK v2) |
| Flyway / migrações | **Removidos** — o schema vira tabela + GSIs no CDK |
| SecurityConfig (JWT) | **Adaptado** — Keycloak → Cognito |

### 4.2 Banco de dados — **DynamoDB on-demand** ✅ (confirmado)

Com US$ 20, o custo de "existir" é o que mata. Comparativo mensal:

| Banco | Modelo | Custo mensal mínimo | Veredito |
|---|---|---|---|
| **DynamoDB (on-demand)** | Por requisição + GB | **~US$ 0** (centavos) | ✅ Única opção viável |
| Aurora Serverless v2 | Mínimo 0.5 ACU | ~US$ 43/mês | ❌ Drena em ~2 semanas ocioso |
| RDS t4g.micro (Postgres) | Por hora | ~US$ 11,50/mês | ❌ Come ~60% do orçamento |
| RDS t3.micro | Por hora | ~US$ 12,40/mês | ❌ Idem |

**Trade-off aceito**: abandona-se JPA/Flyway em favor do SDK do DynamoDB e de *single-table design*. É a parte mais trabalhosa, mas é o único caminho que respeita o orçamento.

### 4.3 Identidade — **Amazon Cognito** (substitui Keycloak)

- O Keycloak exige um servidor (container/instância) — incompatível com "serverless" e com custo fixo.
- **Cognito** é gerenciado, OIDC/OAuth2, e tem *free tier* (até 50 mil MAU) → **US$ 0** para este projeto.
- Impacto: trocar `keycloak-js` (frontend) e o conversor de roles (`SecurityConfig`) — Cognito expõe roles/grupos via claim `cognito:groups`, não `realm_access`.

### 4.4 Pagamento — **Manter Stripe**

O Stripe já está integrado e o desafio é sobre AWS, não sobre o gateway. Manter reduz o escopo. Será adicionado o **webhook** (`checkout.session.completed`) que hoje não existe — peça central da arquitetura orientada a eventos.

### 4.5 Rede — **Sem VPC / sem NAT Gateway**

DynamoDB, API Gateway, Cognito, SNS/SQS e SES são todos acessíveis pela API pública da AWS. **Não usar VPC** evita o **NAT Gateway** (~US$ 0,045/h ≈ **US$ 32/mês**), que sozinho estouraria o orçamento.

### 4.6 Segredos — **SSM Parameter Store** (não Secrets Manager)

- **Secrets Manager** custa US$ 0,40/segredo/mês.
- **SSM Parameter Store** (camada *standard*) é **gratuito** — suficiente para a chave do Stripe e o `client_secret` do Cognito.

### 4.7 Orçamento total estimado

| Serviço | Custo mensal |
|---|---|
| S3 + CloudFront | ~US$ 0,10 – 0,50 |
| API Gateway (HTTP API) | ~US$ 0,01 – 0,20 |
| Lambda (Java + SnapStart) | ~US$ 0 (free tier) |
| DynamoDB on-demand | ~US$ 0,01 – 0,10 |
| Cognito | US$ 0 |
| SNS + SQS | US$ 0 (free tier) |
| SES | ~US$ 0,10 |
| SnapStart (snapshots) | ~US$ 0,05 |
| CloudWatch (logs) | ~US$ 0,10 |
| **Total** | **≈ US$ 1 – 2/mês** |

> Sobra ~US$ 18 de buffer para testes, deploys repetidos e picos durante a apresentação.

---

## 5. Serviços AWS e responsabilidades

| Serviço | Responsabilidade | Substitui |
|---|---|---|
| **S3 + CloudFront** | Hospedar o frontend estático (HTTPS, CDN, cache) | Vercel |
| **API Gateway (HTTP API)** | Porta de entrada REST; roteamento, autorização e **throttling** (substitui o WAF) | Nginx + rotas |
| **AWS Lambda** | Lógica de negócio (catálogo, checkout, consumidores) | Spring Boot |
| **Amazon Cognito** | Identidade/autenticação (OIDC/PKCE) | Keycloak |
| **Amazon DynamoDB** | Persistência principal (+ Streams) | PostgreSQL |
| **Amazon SNS + SQS** | Barramento de eventos + filas desacopladas | *(novo)* |
| **AWS Lambda (consumidores)** | Reagir a eventos (confirmar pedido, e-mail, auditoria) | *(novo)* |
| **Amazon SES** | E-mails transacionais *(começa em sandbox — ver seção 10)* | *(novo)* |
| **SSM Parameter Store** | Segredos (Stripe, client secret) | env vars |
| **Amazon CloudWatch** | Logs, métricas, alarmes | logs da VPS |
| **AWS CDK (TypeScript)** | Definir toda a infra como código | scripts manuais |

---

## 6. Arquitetura orientada a eventos

O coração do desafio. O fluxo de **checkout** é onde o modelo assíncrono agrega valor.

### 6.1 Fluxo de compra (end-to-end)

```
[Frontend SPA]
    │  POST /checkout  (JWT Cognito)
    ▼
[API Gateway] ── autorização (Cognito) ──► [Lambda: create-checkout]
    │ 1. valida itens e estoque
    │ 2. cria Checkout Session no Stripe (client_reference_id = orderId)
    │ 3. grava pedido em DynamoDB (status = PENDING)
    │ 4. retorna URL de pagamento
    ▼
[Stripe] ── usuário paga ──► [webhook: checkout.session.completed]
    │
    ▼
[API Gateway /webhook] ──► [Lambda: stripe-webhook]
    │ 1. valida assinatura (Stripe-Signature)
    │ 2. publica evento no SNS Topic "orders"
    ▼
[SNS Topic: orders]  (fan-out)
    ├──► [SQS: order-confirmed] ──► [Lambda: confirm-order]
    │        • marca pedido PAID + baixa estoque (transação atômica no DynamoDB)
    │
    ├──► [SQS: notify-customer] ──► [Lambda: send-email]
    │        • e-mail de confirmação via SES
    │
    └──► [SQS: audit-log] ──► [Lambda: audit]  (opcional)
             • registro imutável para auditoria
```

> **Nota de empacotamento**: `create-checkout` e `stripe-webhook` são **rotas de uma única Lambda** (Spring Boot); `confirm-order` e `send-email` são handlers **Java puro** (sem Spring). O webhook valida a assinatura com o **corpo bruto** (ver seção 8.5).

### 6.2 Diagrama de arquitetura (referência para o entregável R7)

```mermaid
flowchart LR
    subgraph Cliente
        U[Usuário / Navegador]
    end

    subgraph "AWS — Borda"
        CF[CloudFront] --> S3[S3 - Frontend estático]
        API[API Gateway HTTP (throttling)]
    end

    subgraph "AWS — Identidade"
        COG[Amazon Cognito]
    end

    subgraph "AWS — Computação Serverless"
        L_API[Lambda: API (Spring Boot — catálogo, checkout, webhook)]
        L_CONF[Lambda: confirm-order (Java puro)]
        L_MAIL[Lambda: send-email (Java puro)]
    end

    subgraph "AWS — Eventos"
        SNS[Amazon SNS - orders]
        Q1[SQS - order-confirmed]
        Q2[SQS - notify-customer]
        DLQ[DLQs]
    end

    subgraph "AWS — Dados"
        DDB[(DynamoDB)]
    end

    subgraph "Externo"
        STRIPE[Stripe]
        SES[Amazon SES]
    end

    U --> CF
    U --> API
    CF --> API
    API --> COG
    API --> L_API --> DDB
    L_API --> STRIPE
    STRIPE -- webhook --> API --> L_API --> SNS
    SNS --> Q1 --> L_CONF --> DDB
    SNS --> Q2 --> L_MAIL --> SES
    Q1 -.-> DLQ
    Q2 -.-> DLQ
```

### 6.3 Padrões aplicados

- **Fan-out com SNS → SQS**: um evento "pagamento confirmado" alimenta múltiplos consumidores independentes, cada um com **DLQ** para reprocessamento.
- **Idempotência**: cada consumidor usa `orderId`/`eventId` como chave de idempotência (Stripe reenvia webhooks; SQS entrega *at-least-once*).
- **DynamoDB Streams** (opcional): mudanças de status do pedido disparam *streams* para observabilidade.
- **Falha isolada**: se o e-mail falhar, o pedido já está confirmado; a DLQ registra para retry sem derrubar o fluxo.

---

## 7. Modelo de dados DynamoDB (single-table)

> Projeto de referência — será refinado durante a implementação. A regra de ouro é **modelar pelos padrões de acesso**, não pelas entidades.

### 7.1 Entidades e mapeamento

Tabela única **`ai-r-coffee`** com `PK` (partition key) e `SK` (sort key), mais um **GSI invertido** (`GSI1PK = SK`, `GSI1SK = PK`).

| Entidade | PK | SK | GSI1PK | GSI1SK |
|---|---|---|---|---|
| Categoria | `CAT#<id>` | `META` | — | — |
| Produto | `CAT#<categoryId>` | `PROD#<id>` | `PROD#<id>` | `CAT#<categoryId>` |
| Usuário *(opcional — ver seção 7.3)* | `USER#<sub>` | `META` | `EMAIL#<email>` | `USER#<sub>` |
| Pedido | `USER#<sub>` | `ORDER#<id>` | `ORDER#<id>` | `USER#<sub>` |
| Item do pedido | `ORDER#<id>` | `ITEM#<productId>` | — | — |

Atributos (não-chave) mapeados do domínio atual:

- **Produto**: `name`, `description`, `price` (número), `quantity`, `unitMeasure`, `imageUrl`, `active`, `createdAt`, `updatedAt`.
- **Categoria**: `name`, `description`, `active`, `createdAt`, `updatedAt`.
- **Usuário**: `email`, `userName`, `role`, `active` (chave de sincronização = `sub` do Cognito, análogo ao `keycloak_id` atual).
- **Pedido**: `status` (`PENDING`/`PAID`/`CANCELLED`/`FAILED`), `total`, `sessionId`, `idempotencyKey`, `createdAt`.
- **ItemPedido**: `name`, `price`, `quantity`, **`categoryId`** (denormalizado; o `categoryId` é obrigatório para montar a chave `CAT#<categoryId>` e baixar o estoque no `confirm-order`).

### 7.2 Padrões de acesso atendidos

| Operação | Mecanismo |
|---|---|
| Produto por ID | `GetItem` (PK=`CAT#<cat>`) ou Query no GSI1 por `PROD#<id>` |
| Produtos por categoria | `Query` em PK=`CAT#<categoryId>`, SK `begins_with PROD#` |
| Listar categorias ativas | `Query`/`Scan` com filtro `active=true` (catálogo pequeno) |
| Usuário por `sub` | `GetItem` PK=`USER#<sub>` |
| Usuário por e-mail (admin) | `Query` GSI1 `EMAIL#<email>` |
| Pedido por ID | `Query` GSI1 `ORDER#<id>` |
| Pedidos do usuário | `Query` PK=`USER#<sub>`, SK `begins_with ORDER#` |
| Itens de um pedido | `Query` PK=`ORDER#<id>`, SK `begins_with ITEM#` |

### 7.3 Considerações

- **Busca por nome (`/products/search`)**: o catálogo é pequeno e o frontend já carrega todos os produtos (`getAllActiveProducts`) e filtra no cliente. A busca pode usar `begins_with`/filtro em memória. Full-text (Elasticsearch/OpenSearch) está **fora** do orçamento.
- **Entidade Usuário é opcional**: com o Cognito, o `sub` basta para autenticar/autorizar — a tabela/GSI de usuários só é criada se sobrar tempo (o `UserService` fica por último).
- **Estoque atômico com `TransactWriteItems`**: o `confirm-order` executa uma **transação** que (1) atualiza o pedido `PENDING → PAID` com `ConditionExpression` (`status = PENDING`) e (2) decrementa o estoque de **cada item** via `CAT#<categoryId>` (o `categoryId` está denormalizado no item do pedido).
- **Idempotência de reenvio**: se o pedido já estiver `PAID` (reenvio do webhook do Stripe), a condição `status = PENDING` falha → tratar como **sucesso idempotente** (não reprocessar, não enviar e-mail duplicado).
- **Limitação documentada**: estoque insuficiente **depois** do pagamento é caso extremo (exigiria reembolso manual); registrar como limitação conhecida em vez de tentar resolver em runtime.
- **Limite da transação**: `TransactWriteItems` aceita até 25 itens (100 na versão recente) — irrelevante para um carrinho de cafeteria, mas vale registrar.
- **IDs**: corrigir `products.json` para usar `UUID` reais (ou removê-lo), eliminando a inconsistência de tipos.

---

## 8. Planejamento da infraestrutura com AWS CDK

### 8.1 Stack e linguagem

- **Linguagem do CDK: TypeScript** — mais exemplos, tipagem forte e padrão recomendado pela AWS.
- Estrutura em **constructs/stack independentes** para facilitar manutenção e *rollback*.

### 8.2 Estrutura de diretórios proposta

```
infra/
├── bin/app.ts                # entrypoint do CDK
├── lib/
│   ├── frontend-stack.ts     # S3 + CloudFront + ACM (config.js gerado no deploy)
│   ├── identity-stack.ts     # Cognito User Pool + App Client (PKCE)
│   ├── database-stack.ts     # DynamoDB (tabela + GSIs + streams)
│   ├── api-stack.ts          # API Gateway (rotas + autorização Cognito)
│   ├── compute-stack.ts      # Lambda de API (Spring Boot) + consumidores Java puro + IAM
│   ├── events-stack.ts       # SNS + SQS + DLQs + assinaturas
│   └── observability-stack.ts# CloudWatch logs, métricas, alarmes
├── cdk.json
└── package.json
```

### 8.3 Mapeamento stacks ↔ infra atual

| Stack CDK | Substitui / equivale a |
|---|---|
| `frontend-stack` | Vercel (S3 + CloudFront) |
| `identity-stack` | Keycloak (Cognito) |
| `database-stack` | PostgreSQL (DynamoDB) |
| `api-stack` + `compute-stack` | Nginx + Spring Boot (API Gateway + Lambda) |
| `events-stack` | *(novo)* — não existe hoje |
| `observability-stack` | *(novo)* — logs da VPS |

### 8.4 Boas práticas embutidas no CDK

- **IAM least-privilege**: cada Lambda recebe apenas as permissões que usa (ex.: `confirm-order` escreve em `orders`/`products`; `send-email` só lê e chama SES).
- **Segredos no SSM Parameter Store**, nunca no código.
- **`removalPolicy`**: `RETAIN` para dados (DynamoDB, bucket de imagens), `DESTROY` apenas em dev.
- **Ambientes**: `--context env=dev|prod`, idealmente com contas separadas.
- **Domínio próprio**: CloudFront + ACM para o frontend; API Gateway com domínio customizado (opcional — a URL padrão do CloudFront já atende R6).

### 8.5 Decisões de implementação (Lambda e CDK)

- **Uma Lambda de API (Spring Boot)**: catálogo, checkout e webhook ficam na mesma Lambda atrás do `aws-serverless-java-container` — menos artefatos e pontos de deploy.
- **Consumidores como Java puro**: `confirm-order` e `send-email` são *handlers* simples (`RequestHandler`) **sem Spring**, com *cold start* mais rápido.
- **SnapStart exige versão publicada**: o SnapStart só se aplica a versões publicadas — o CDK aponta o API Gateway para o **alias** da Lambda (ex.: `currentVersion`), nunca para `$LATEST`.
- **`config.js` gerado no deploy**: para quebrar a dependência circular Cognito ↔ CloudFront, o `config.js` é gerado com `Source.data`/`Source.jsonData` injetando os *outputs* (domínio CloudFront, IDs do Cognito, URL do API Gateway).
- **Webhook com corpo bruto**: a assinatura do Stripe só valida com o corpo **exatamente como chegou**; no HTTP API ele pode vir em **base64** (`isBase64Encoded`) — decodificar antes de validar e nunca re-serializar.

---

## 9. Etapas de implementação e publicação

Ordem incremental — cada fase é entregável e testável.

### Fase A — Fundação e IaC
1. Criar o app CDK (`infra/`) com os stacks base: S3 + CloudFront para o frontend.
2. Publicar o **frontend estático atual** no S3/CloudFront (ainda apontando para a API Oracle como ponte) → **URL pública na AWS** já atendida.
3. Gerar o `config.js` no deploy via `Source.data`/`Source.jsonData`, injetando os *outputs* (domínio CloudFront, IDs Cognito, URL API Gateway) — quebra a dependência circular Cognito ↔ CloudFront. **Por isso o plano começa pelo frontend.**
4. Configurar ACM + domínio (se aplicável).

### Fase B — Identidade
4. Migrar **Keycloak → Cognito**: User Pool + App Client (PKCE), roles `ADMIN`/`CONSUMER` viram *groups* do Cognito.
5. Atualizar `js/auth.js` (trocar `keycloak-js` por cliente Cognito) e `js/config.js`.

### Fase C — Persistência serverless
6. Definir o **modelo single-table** (tabela + GSIs) no CDK.
7. Portar regras de negócio (create/list/active/inactive) para a camada de acesso DynamoDB.

> **Entidade Usuário é opcional** e fica por último: com o Cognito, o `sub` basta para autenticar/autorizar — o `UserService` e a tabela de usuários só entram se sobrar tempo.

### Fase D — API e catálogo
8. Criar **API Gateway + Lambdas** de catálogo (produtos, categorias, busca), replicando os endpoints atuais.
9. Corrigir **IDs do fallback** (`products.json` com UUIDs reais ou removido).
10. Apontar `js/config.js` para o novo API Gateway.

### Fase E — Checkout orientado a eventos
11. Implementar a rota `create-checkout` (na Lambda de API): validar, criar sessão Stripe, gravar pedido `PENDING`.
12. Implementar a rota `stripe-webhook` (na Lambda de API): validar assinatura com o **corpo bruto**, publicar no SNS.
13. Criar **SNS + SQS + DLQs** e os consumidores **Java puro**: `confirm-order` (baixa estoque + `PAID` via `TransactWriteItems`), `send-email` (SES).
14. Reescrever `checkout/sucesso.html` para **consultar o status real** do pedido na API.

### Fase F — Diagrama, README e publicação
15. Gerar o **diagrama de arquitetura** (Miro/draw.io/Excalidraw → exportar PNG/SVG).
16. Atualizar o **README** raiz (arquitetura, execução e `cdk deploy`).
17. `cdk deploy` em produção + testes de ponta a ponta (login, catálogo, pagamento de teste, webhook, estoque).

---

## 10. Armadilhas de custo e segurança

| Risco | Impacto | Mitigação |
|---|---|---|
| **NAT Gateway** | ~US$ 32/mês | **Não usar VPC** — todos os serviços via API pública |
| **AWS WAF** | ~US$ 5/mês (ACL) + regras | **Não usar** — trocar por **throttling do API Gateway** |
| **Aurora Serverless v2** (ACU mínimo) | ~US$ 43/mês | Usar **DynamoDB on-demand** |
| **Secrets Manager** | US$ 0,40/segredo | Usar **SSM Parameter Store** (grátis) |
| **SES em sandbox** | e-mail não chega a destinatários não verificados | Pedir acesso de produção **cedo**; até lá, a falha vai para a DLQ |
| SnapStart + pool JDBC *stale* | erros pós-thaw | Eliminado ao usar DynamoDB (sem pool) |
| SnapStart aplicado ao `$LATEST` | SnapStart não ativa | Apontar o API Gateway para o **alias** da versão publicada |
| Webhook com corpo re-serializado | assinatura inválida | Validar com o **corpo bruto**; tratar `isBase64Encoded` |
| Webhook sem validação de assinatura | fraude / pedidos falsos | Validar `Stripe-Signature` com o secret do webhook |
| Decremento de estoque não idempotente | estoque inconsistente | `TransactWriteItems` + condição `status = PENDING` |
| Página de sucesso confiando na URL | "pagamento aprovado" falso | Consultar status real do pedido na API |

---

## 11. Pontos em aberto

Estes pontos têm um padrão assumido (listado abaixo) e **não bloqueiam** o início da implementação — mas convém confirmar:

1. **Identidade → Cognito**: assumido como substituto do Keycloak (serverless + free tier). Alternativa (se for obrigatório manter Keycloak) seria rodá-lo em ECS Fargate, o que reintroduz custo fixo — **não recomendado**.
2. **Domínio**: assumido o uso da URL padrão do CloudFront para R6. Um domínio próprio via Route 53 (hosted zone ~US$ 0,50/mês) é opcional.
3. **Stripe em modo teste**: para a demo, chaves de teste e webhook apontando para o API Gateway de dev são suficientes.
4. **Chave de idempotência do pedido**: proposto `orderId` (UUID) gerado no `create-checkout` e usado como `client_reference_id` do Stripe.
5. **Entidade Usuário é opcional**: com o Cognito, o `sub` basta; o `UserService` fica por último, se sobrar tempo.
6. **SES em sandbox**: pedir acesso de produção **cedo** (pode demorar); até lá, a falha vai para a DLQ sem afetar o pedido.

---

## 12. Checklist dos entregáveis

- [ ] **Repositório GitHub** — código + `infra/` (CDK) + este plano
- [ ] **URL pública da loja** — CloudFront (frontend) + API Gateway (backend)
- [ ] **Diagrama de arquitetura** — versão visual do mermaid da seção 6.2
- [ ] **README** — arquitetura, como executar e `cdk deploy`
- [ ] Frontend apontando para a AWS (sem dependência da Oracle Cloud)
- [ ] Backend 100% serverless (sem EC2/VPS)
- [ ] Fluxo de compra orientado a eventos (SNS → SQS → Lambda)
- [ ] Decremento de estoque + persistência de pedidos (hoje inexistentes)
