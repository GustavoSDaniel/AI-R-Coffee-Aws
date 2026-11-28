# AI/R Coffee ☕

> E-commerce **headless** de café, acessórios e brindes — entrega do **Desafio 1 · Commerce Serverless AWS** do Bootcamp **AI/R · Trilha Commerce**.

**Vitrine estática (Vanilla JS)** + **API em Spring Boot** publicados **100% serverless na AWS**, com identidade **Amazon Cognito**, persistência **DynamoDB** (single-table) e um checkout **orientado a eventos** (SNS → SQS → Lambda) com pagamento real via **Stripe**.

---

## 1. Visão geral da arquitetura

Toda a infraestrutura é provisionada como código via **AWS CDK** (TypeScript), em cinco stacks:

| Stack | Serviços | Responsabilidade |
|---|---|---|
| **FrontendStack** | S3 + CloudFront | Site estático (HTML/CSS/JS), servido por CDN |
| **IdentityStack** | Amazon Cognito | Autenticação (User Pool + grupos `ADMIN`/`CONSUMER`) |
| **DatabaseStack** | DynamoDB (single-table + GSI) | Catálogo, usuários e pedidos na mesma tabela |
| **ApiStack** | Lambda (Spring Boot) + API Gateway HTTP | Catálogo, checkout, consulta de pedidos e webhook do Stripe |
| **EventsStack** | SNS + SQS + Lambda + SES | Fluxo de pedido pós-pagamento (fan-out assíncrono) |

![Arquitetura AWS](docs/diagram/arquitetura-aws.svg)

### Fluxo de compra (orientado a eventos)

```
[Frontend] ── POST /checkout (JWT Cognito) ──► [Lambda: API]
    1. valida itens e estoque
    2. cria Checkout Session no Stripe (client_reference_id = orderId)
    3. grava pedido PENDING no DynamoDB
    4. retorna URL de pagamento

[Stripe] ── checkout.session.completed ──► [webhook /webhook/stripe]
    1. valida assinatura (Stripe-Signature)
    2. publica evento no SNS "orders"

[SNS orders]  (fan-out)
    ├──► [SQS order-confirmed] ──► [Lambda confirm-order]  (PAID + baixa estoque, TransactWriteItems)
    └──► [SQS notify-customer] ──► [Lambda send-email]     (e-mail via SES)
```

Pontos-chave:

- **Custo "de ficar parado" ~ US$ 0**: DynamoDB on-demand, sem EC2/VPS, sem NAT Gateway, sem VPC, segredos no SSM Parameter Store (free tier).
- **Idempotência**: o consumidor `confirm-order` só confirma se o pedido estiver `PENDING` — reenvios do webhook não duplicam baixa de estoque.
- **Falha isolada**: cada fila tem a sua **DLQ**; se o e-mail falhar (ex.: SES em sandbox), o pedido já foi confirmado e a mensagem aguarda reprocessamento.
- **Robustez no front**: o catálogo tem *fallback* local (`products.json`); se a API cair, a vitrine continua de pé.

---

## 2. Estrutura do repositório

```
AI-R-Coffee-Aws/
├── frontend/            # Site estático (Headless Commerce) — S3 + CloudFront
│   ├── index.html       # Shell da aplicação
│   ├── products.json    # Catálogo local (fallback headless)
│   ├── checkout/        # Página de sucesso (consulta o status real do pedido)
│   ├── css/  js/  assets/
│   └── README.md
├── ai-r-coffee-api/     # API em Spring Boot — Lambda (AWS Lambda Web Adapter)
│   ├── src/             # Código Java (controllers, services, repositories DynamoDB)
│   ├── Dockerfile.lambda# Imagem de container para a Lambda
│   ├── pom.xml
│   └── README.md
├── order-consumers/     # Consumidores Java puro (confirm-order + send-email)
│   ├── src/main/        # Handlers (RequestHandler, sem Spring)
│   ├── src/test/        # Testes unitários
│   └── pom.xml
├── infra/               # AWS CDK (TypeScript) — toda a infraestrutura
│   ├── bin/infra.ts     # Composição das 5 stacks
│   ├── lib/             # frontend, identity, database, api, events
│   └── test/            # Testes de synth (Jest)
├── docs/
│   ├── "Desafio 1 - Commerce Serverless AWS.pdf"
│   ├── MIGRATION_PLAN.md# Plano detalhado da migração (decisões + fases)
│   └── diagram/         # Diagrama de arquitetura AWS (SVG/PNG + fonte .mmd)
└── README.md            # Este arquivo
```

---

## 3. Documentação por pasta

- 📦 **[Frontend — `frontend/README.md`](frontend/README.md)** — vitrine headless, fallback, carrinho, dark mode e autenticação Cognito.
- ⚙️ **[API Backend — `ai-r-coffee-api/README.md`](ai-r-coffee-api/README.md)** — endpoints, segurança JWT/Cognito, modelo de dados DynamoDB e variáveis de ambiente.


---

## 4. Como implantar (deploy)

> Pré-requisitos: Node.js 18+, AWS CDK v2 instalado, credenciais AWS configuradas, Java 21 e Maven (para os builds).

```bash
# 1. Build dos artefatos Java (API via Docker no deploy; consumidores precisam do jar)
cd order-consumers
mvn -q package          # gera target/order-consumers.jar

# 2. Crie os segredos do Stripe no SSM (uma única vez)
aws ssm put-parameter --name /ai-r-coffee/stripe/secret-key     --value sk_test_... --type SecureString
aws ssm put-parameter --name /ai-r-coffee/stripe/webhook-secret --value whsec_...   --type SecureString

# 3. Synthesize e implante
cd ../infra
npm install
npx cdk bootstrap      # se ainda não bootstrapped
npx cdk deploy --all --context sesFromEmail=no-reply@example.com
```

Os **outputs** do deploy incluem a URL do CloudFront (loja) e a URL do API Gateway (backend), usadas para configurar o webhook do Stripe.

---

## 5. Como rodar localmente (desenvolvimento)

### Frontend

```bash
cd frontend
python3 -m http.server 8080
# http://localhost:8080
```

O `products.json` (fallback) já é suficiente para a vitrine; login e checkout dependem da API e do Cognito.

### API

A API usa DynamoDB, Cognito e Stripe — para rodar localmente basta apontar as variáveis para os recursos criados (ou mockar):

```bash
cd ai-r-coffee-api
./mvnw spring-boot:run
```

Consulte o [README da API](ai-r-coffee-api/README.md) para a lista completa de variáveis de ambiente.

---

## 6. Tecnologias

| Área | Stack |
|---|---|
| **Frontend** | HTML5 · CSS3 · Vanilla JS (ES6+) — sem frameworks ou bundlers |
| **Backend** | Java 21 · Spring Boot 4.1.1 (empacotado como container via AWS Lambda Web Adapter) |
| **Banco de dados** | Amazon DynamoDB (single-table, Enhanced Client — AWS SDK v2) |
| **Identidade** | Amazon Cognito (User Pool + grupos `ADMIN`/`CONSUMER`) |
| **Pagamento** | Stripe (Checkout Sessions + webhook) |
| **Eventos** | Amazon SNS → Amazon SQS (com DLQs) → Lambda |
| **E-mail** | Amazon SES |
| **IaC** | AWS CDK (TypeScript) |

---

## Licença

[Apache License 2.0](LICENSE)
