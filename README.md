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
│   ├── MIGRATION_PLAN.md# Rascunho local do plano (gitignored, não versionado)
│   └── diagram/         # Diagrama de arquitetura AWS (SVG com ícones oficiais AWS)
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
npx cdk deploy --all -c alertEmail=voce@exemplo.com -c sesFromEmail=no-reply@exemplo.com
```

Os **outputs** do deploy incluem a URL do CloudFront (loja) e a URL do API Gateway (backend), usadas para configurar o webhook do Stripe.

---

## 5. Checkout, pagamento e cadastro (modo teste)

Tudo roda em **modo teste** do Stripe (chave `sk_test_...`): nenhum dinheiro real circula.

### 5.1 Configurar o webhook do Stripe

O webhook é o que move o pedido de `PENDING` para `PAID` (e dispara o e-mail de confirmação). Configure-o no painel:

1. Acesse **Developers → Webhooks → Add endpoint** (https://dashboard.stripe.com/test/webhooks).
2. **Endpoint URL**: `https://<api-gateway-id>.execute-api.us-east-1.amazonaws.com/webhook/stripe`
   (a URL base sai do output `ApiUrl` da stack `AirCoffee-Api`; o path é `/webhook/stripe`, **sem** o prefixo `/api/v1`).
3. **Eventos a assinar**:
   - `checkout.session.completed`
   - `payment_intent.succeeded`
4. Copie o **Signing secret** (`whsec_...`) e grave-o no SSM:

   ```bash
   aws ssm put-parameter --name /ai-r-coffee/stripe/webhook-secret \
     --value whsec_... --type SecureString
   ```

> A API valida a assinatura (`Stripe-Signature`) em toda notificação; eventos não assinados são rejeitados com `400`.

### 5.2 Cartões de teste

No Stripe Checkout, use o cartão que **sempre aprova**:

| Cartão | Resultado |
|---|---|
| `4242 4242 4242 4242` | ✅ Pagamento aprovado |
| `4000 0000 0000 0002` | ❌ Recusado (declined) |
| `4000 0000 0000 9995` | ❌ Fundos insuficientes |
| `4000 0000 0000 3220` | 🔐 Exige 3-D Secure (clique em "Complete") |

Validade: qualquer data futura (ex.: `12/34`) · CVC: qualquer 3 dígitos · Nome/CEP: qualquer valor.

### 5.3 Cadastro de usuários (sem e-mail de verificação)

O User Pool do Cognito usa `autoVerify: { email: true }` — a conta é **confirmada automaticamente**, sem envio de código de verificação. Ou seja:

- **Qualquer e-mail funciona** para cadastro (não precisa ser real nem confirmar nada).
- ⚠️ A recuperação de senha é `EMAIL_ONLY` (`identity-stack.ts`), então um e-mail falso **não consegue recuperar** a senha esquecida — para contas de teste, use um e-mail real se quiser testar a recuperação.

---

## 6. Como rodar localmente (desenvolvimento)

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

## 7. Tecnologias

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

## 8. Como destruir (limpeza completa)

> `cdk destroy` mexe na conta AWS real — confirme antes. Antes de re-deployar, remova também LogGroups legados auto-criados por Lambdas (`/aws/lambda/...`) se existirem, para evitar o erro "already exists".

```bash
cd infra
npx cdk destroy --all -c alertEmail=voce@exemplo.com
```

O `destroy` remove a maioria dos recursos. **O que sobra (o CDK não remove)** e como limpar:

| Recurso | Por que sobra | Como limpar |
|---|---|---|
| Tabela DynamoDB `ai-r-coffee` | `removalPolicy: RETAIN` (dados de negócio) | `aws dynamodb delete-table --table-name ai-r-coffee` |
| Parâmetros SSM do Stripe | criados fora do CDK (`put-parameter`) | `aws ssm delete-parameter --name /ai-r-coffee/stripe/secret-key` e `.../webhook-secret` |
| Stack/bucket do bootstrap (`CDKToolkit`) | o bootstrap é separado do app | esvaziar o bucket e `aws cloudformation delete-stack --stack-name CDKToolkit` |

Os **usuários do Cognito são removidos** junto com o User Pool (`removalPolicy: DESTROY`) — não sobram. O bucket do frontend e os LogGroups também são `DESTROY`.

---

## 9. Limitações conhecidas

- **SES em sandbox**: e-mails só chegam a destinatários verificados até liberar produção. Falha de e-mail vai para a DLQ, sem afetar o pedido.
- **Cold start da API**: Spring Boot em Lambda tem *init* frio. Medição real pendente — ver seção 11.
- **Sem reembolso automático**: estoque insuficiente *após* o pagamento (caso extremo) exige reembolso manual no Stripe.
- **Região única** (`us-east-1`): sem multi-região / disaster recovery.
- **Sem AWS WAF**: a proteção de borda é o throttling do API Gateway (seção 10).
- **Reconciliação de `PENDING`**: pedidos `PENDING` expiram via TTL (24h) e o webhook trata `checkout.session.expired`; não há job periódico de conciliação com o Stripe.

---

## 10. Operação e custos

- **Retenção de logs**: 14 dias em todas as Lambdas + access log do API Gateway (LogGroups explícitos, `DESTROY`).
- **Throttling HTTP API**: `$default` = 20 req/s (burst 40); `POST /api/v1/checkout/session` e `GET /api/v1/orders/{orderId}` mais restritivos (5 req/s, burst 10). O webhook do Stripe herda o padrão (não é limitado de forma agressiva). Sem reserved concurrency.
- **TTL DynamoDB**: atributo `ttl` habilitado; apenas pedidos `PENDING` recebem `ttl = createdAt + 24h` (casado com a sessão Stripe); o `confirm-order` remove o atributo ao marcar `PAID`. Catálogo/estoque nunca expiram.
- **Budget AWS**: US$ 10/mês com alertas em 50%, 80%, 100% (real) e 100% (previsto).
- **Alarmes**: 1 por DLQ (`ApproximateNumberOfMessagesVisible ≥ 1`) → tópico SNS `ai-r-coffee-alerts` com assinatura de e-mail. Total: 2 alarmes (dentro do free tier de 10).
- **E-mail de alerta**: obrigatório — passe via `-c alertEmail=voce@exemplo.com` (context) ou variável `ALERT_EMAIL`. Nunca commitar o e-mail no repositório.

Custo "parado" esperado: **~US$ 0/mês** (DynamoDB on-demand, sem VPC/NAT, Lambda/SNS/SQS no free tier, 2 alarmes no free tier).

---

## 11. Cold start: antes/depois e como medir

Otimizações aplicadas na API (Spring Boot em Lambda):

- `spring.main.lazy-initialization=true` — o contexto Spring não é montado por completo no *init*.
- Inicialização **sem rede** (sem discovery/telemetria no arranque).
- **Clientes AWS como singletons** (DynamoDB Enhanced Client, SNS, Stripe) — reutilizados entre invocações.

**Como medir** (CloudWatch Logs Insights no log group `/aws/lambda/ai-r-coffee-api`):

```text
fields @timestamp, @message
| filter @message like /REPORT/
| parse @message /Init Duration: (?<initMs>[\d.]+) ms/
| filter ispresent(initMs)
| stats count(*) as coldStarts, min(initMs) as minInit, avg(initMs) as avgInit, max(initMs) as maxInit
```

`Init Duration` só aparece em invocações **frias** (primeira chamada após idle/redeploy) — é o cold start. `Duration`/`Billed Duration` são o total/billing da execução.

**Baseline (antes)**: medir `Init Duration` numa versão sem as otimizações e registrar aqui. **Depois**: repetir na versão atual. Números reais pendentes de captura (ex.: `init ~X ms → ~Y ms`).

---

## Licença

[Apache License 2.0](LICENSE)
