# CLAUDE.md

Guia para trabalhar neste repositório. Complementa o `README.md` (visão geral e deploy) com os comandos e convenções práticas do dia a dia.

## O que é

E-commerce **headless** de café/acessórios/brindes — "Desafio 1 · Commerce Serverless AWS" do Bootcamp AI/R (Trilha Commerce). Publicado **100% serverless na AWS**: frontend estático (Vanilla JS) no S3 + CloudFront, API Spring Boot em uma única Lambda (AWS Lambda Web Adapter) atrás de API Gateway HTTP, identidade Cognito, persistência DynamoDB *single-table* e checkout orientado a eventos (SNS → SQS → Lambda) com pagamento Stripe.

## Arquitetura (fluxo de compra)

```
[Frontend] ── POST /api/v1/checkout/session (JWT Cognito) ──► [Lambda: API]
    valida itens/estoque → cria Checkout Session no Stripe → grava pedido PENDING → devolve URL

[Stripe] ── checkout.session.completed ──► [POST /webhook/stripe]
    valida assinatura Stripe-Signature → publica no SNS "orders"

[SNS orders] (fan-out)
    ├──► [SQS order-confirmed] ──► [Lambda confirm-order]  (PAID + baixa estoque via TransactWriteItems)
    └──► [SQS notify-customer] ──► [Lambda send-email]     (e-mail via SES)
```

5 stacks CDK (`infra/lib/`): `frontend-stack`, `identity-stack`, `database-stack`, `api-stack`, `events-stack`.

## Módulos e comandos

| Módulo | Stack | Comandos úteis |
|---|---|---|
| `frontend/` | HTML/CSS/Vanilla JS (sem framework/bundler) | `npm test` (Jest); servir local: `python3 -m http.server 8080` |
| `ai-r-coffee-api/` | Java 21 · Spring Boot 4.1.1 (Maven) | `./mvnw spring-boot:run` (porta 7070); `./mvnw test`; imagem: `docker build -f Dockerfile.lambda -t ai-r-coffee-api .` |
| `order-consumers/` | Java puro (handlers `RequestHandler`, sem Spring) | `mvn package` → gera `target/order-consumers.jar` |
| `infra/` | AWS CDK (TypeScript) | `npm install`, `npm run build`, `npm test` (Jest), `npx cdk synth` |

- **Backend** usa DynamoDB Enhanced Client (AWS SDK v2) — **não há JPA/JDBC/Flyway**. Schema definido no CDK, não em migrations.
- **API local** sobe em `7070`; na Lambda roda em `8080` (via Web Adapter, `PORT=8080`).
- Compilação da API exige `--enable-preview` (virtual threads habilitadas).

## Convenções e pegadinhas importantes

- **DynamoDB single-table** (`ai-r-coffee`, on-demand, GSI invertido `GSI1`): acesso por padrões, não por entidades. `PK`/`SK`/`GSI1PK`/`GSI1SK` + discriminador `itemType` (`CATEGORY`, `PRODUCT`, `USER`, `ORDER`, `ORDER_ITEM`). Ver tabela completa em `ai-r-coffee-api/README.md`.
- **Segredos no SSM Parameter Store** (nunca env vars em produção): `/ai-r-coffee/stripe/secret-key` e `/ai-r-coffee/stripe/webhook-secret`. A API lê via `SecretsProvider` (fallback: env, só para dev). Não usar Secrets Manager (custo).
- **Roles Cognito**: groups `ADMIN`/`CONSUMER` → claims `cognito:groups` → mapeadas para `ROLE_ADMIN`/`ROLE_CONSUMER`. `keycloakId` no modelo ainda guarda o `sub` do Cognito (legado do projeto original).
- **Webhook do Stripe**: validar com o **corpo bruto** (`Stripe-Signature`), sem re-serializar; no HTTP API o body pode vir base64 (`isBase64Encoded`). Path é `/webhook/stripe`, **sem** prefixo `/api/v1`.
- **Idempotência**: `confirm-order` só confirma se `status = PENDING` (reenvio do webhook não duplica baixa de estoque nem e-mail). Falha de e-mail vai para a DLQ sem afetar o pedido.
- **Sem VPC / sem NAT Gateway** (custo). SES pode estar em sandbox — e-mails só chegam a destinatários verificados até liberar produção.
- **Implantar é destrutivo/real**: `cdk deploy` mexe em conta AWS real — confirmar com o usuário antes.

## Docs relevantes

- `README.md` — visão geral, deploy e configuração do webhook/cartões de teste.
- `docs/MIGRATION_PLAN.md` — decisões de arquitetura e justificativas (Keycloak→Cognito, Postgres→DynamoDB, etc.).
- `ai-r-coffee-api/README.md` — endpoints, modelo de dados e variáveis de ambiente.
- `frontend/README.md` — vitrine, fallback, carrinho e auth.
- `infra/AGENTS.md` — instruções específicas para o código CDK (ler os READMEs dos módulos de serviço antes de escrever constructs).
