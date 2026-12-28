# Arquitetura — Mapeamento de infra (Fase 0)

> Registro do mapeamento de stacks/Lambdas/filas + procedimento de medição de cold start.
> Fonte autoritativa: `infra/lib/*.ts` e `infra/bin/infra.ts` (branch `main`).
> Data do mapeamento: 2026-12-23.

## 1. Stacks CDK (5)

App em `infra/bin/infra.ts`, ordem de instanciação e dependências:

| Stack | Responsabilidade | Recursos de computação |
|---|---|---|
| `AirCoffee-Frontend` | S3 (site) + CloudFront | — (sem Lambda) |
| `AirCoffee-Identity` | Cognito (UserPool, Client, Managed Login, grupos) | 1 Lambda (trigger) |
| `AirCoffee-Database` | DynamoDB single-table `ai-r-coffee` (on-demand, PITR) | — (sem Lambda) |
| `AirCoffee-Api` | 1 Lambda container (Spring Boot) + API Gateway HTTP + seed + config.js | 1 Lambda |
| `AirCoffee-Events` | SNS + 2 SQS + 2 DLQs + 2 consumidores | 2 Lambdas |

## 2. Inventário de Lambdas (4)

| Lambda | Stack | Runtime / pacote | Memória | Timeout | SnapStart | Alias/versão no trigger |
|---|---|---|---|---|---|---|
| `ApiFunction` | Api | Container image — Eclipse Temurin 21 JRE + Lambda Web Adapter 0.9.0 (Spring Boot), arch x86_64 | 2048 MB | 29 s | **N/A** (container não suporta SnapStart) | `$LATEST` (via `HttpLambdaIntegration`) |
| `PreSignUpTrigger` | Identity | Node.js 22.x (código inline) | 128 MB (default, não setado) | 3 s (default, não setado) | não configurado | Cognito `PRE_SIGN_UP`, `$LATEST` |
| `ConfirmOrderFunction` | Events | Java 21 (zip, fat jar) x86_64 | 512 MB | 30 s | **não configurado** | SQS event source, `$LATEST` |
| `SendEmailFunction` | Events | Java 21 (zip, fat jar) x86_64 | 512 MB | 30 s | **não configurado** | SQS event source, `$LATEST` |

**Observações sobre SnapStart / versões:**
- Nenhuma Lambda usa SnapStart. A da API é container (SnapStart indisponível para container images).
- Os dois consumidores Java (zip) poderiam usar SnapStart, mas não o configuram **e** não publicam versões/aliases (sem `currentVersion`/`alias`), então SnapStart seria inócuo hoje.
- Nenhum `alias`/`currentVersion` é definido em lugar nenhum: API Gateway, Cognito e SQS apontam todos para `$LATEST`.

## 3. API Gateway HTTP (HttpApi, `apigatewayv2`)

Rotas (ambas para a mesma Lambda `ApiFunction` via `$LATEST`, sem alias):

| Rota | Métodos | Integração | Alvo |
|---|---|---|---|
| `/{proxy+}` | ANY | `HttpLambdaIntegration` | `ApiFunction` (`$LATEST`) |
| `/` | ANY | `HttpLambdaIntegration` | `ApiFunction` (`$LATEST`) |

- **`/webhook/stripe` (POST)**: **não** tem rota dedicada no API Gateway — é capturada pelo catch-all `/{proxy+}` e atendida pelo controller Spring `StripeWebhookController` (`@RequestMapping("/webhook/stripe")`), com `permitAll` no `SecurityConfig` (validação por assinatura Stripe, não por JWT). Também aponta para `$LATEST`.
- CORS: `allowOrigins` = domínio CloudFront + `localhost:5500/3000` (http), `allowMethods ANY`, `allowHeaders *`.

## 4. SNS / SQS / DLQs / event sources

```
SNS "ai-r-coffee-orders" (fan-out, rawMessageDelivery: true)
  ├── SQS "ai-r-coffee-order-confirmed"  ──▶ Lambda ConfirmOrderFunction (TransactWriteItems: baixa estoque + PAID)
  └── SQS "ai-r-coffee-notify-customer"  ──▶ Lambda SendEmailFunction    (SES: e-mail de confirmação)
```

| Fila | DLQ | visibilityTimeout | maxReceiveCount (redrive) | Retenção DLQ | Event source → Lambda | batchSize | reportBatchItemFailures |
|---|---|---|---|---|---|---|---|
| `ai-r-coffee-order-confirmed` | `ai-r-coffee-order-confirmed-dlq` | 30 s | 3 | 14 dias | `ConfirmOrderFunction` | 10 | ✅ habilitado |
| `ai-r-coffee-notify-customer` | `ai-r-coffee-notify-customer-dlq` | 30 s | 3 | 14 dias | `SendEmailFunction` | 10 | ✅ habilitado |

- DLQs criadas sem `visibilityTimeout` explícito → default 30 s.
- Ambos consumidores usam o mesmo artefato `order-consumers/target/order-consumers.jar` com handlers distintos (build único, jars pequenos).
- Assinaturas SNS→SQS com `rawMessageDelivery: true` (JSON cru, sem envelope SNS).

## 5. Cold start — medição

**Status AWS (medido em 2026-12-28, perfil `aluno`, conta `023191570784`):** o
`Init Duration` da `ApiFunction` caiu de **~10,0 s** (min 9.999 ms / média
9.999,7 ms / max 10.000,2 ms, n=12 cold starts em 7 dias — `INIT_REPORT ...
Status: timeout` em todas as amostras) para **~9,5 s** (9.497,69 ms em 1 cold
start logo após o re-deploy com o tuning JVM do `Dockerfile.lambda`): a fase
`init` agora **conclui sem estourar o teto de 10 s do Lambda** (sem `Status:
timeout`). O Spring Boot sobe em ~6,8 s. `Max Memory Used` ≈ 273 MB (dos 2.048 MB
alocados; antes ~330–360 MB).

### Procedimento exato para o usuário (rodar com credenciais)

```bash
# 0. Confirmar identidade/região
aws sts get-caller-identity
aws configure get region   # usar a mesma região do deploy

# 1. Nomes físicos das funções e parâmetros
aws lambda list-functions \
  --query 'Functions[].[FunctionName,PackageType,MemorySize,Timeout]' \
  --output table

# 2. Cold start da API (a principal — container Spring Boot, maior impacto).
#    O log group da API é EXPLÍCITO (/aws/lambda/ai-r-coffee-api), não o nome físico.
aws logs filter-log-events \
  --log-group-name /aws/lambda/ai-r-coffee-api \
  --filter-pattern "REPORT" \
  --start-time $(($(date +%s)-3600))000 \
  --query 'events[].message' \
  --output text | grep -E "Init Duration|Restore Duration|Duration|Memory"

# 3. Idem para os consumidores Java (zip)
aws logs filter-log-events \
  --log-group-name /aws/lambda/<ConfirmOrderFunction> \
  --filter-pattern "REPORT" \
  --start-time $(($(date +%s)-3600))000 \
  --query 'events[].message' --output text
# ... repetir para <SendEmailFunction>

# 4. Alternativa via CloudWatch Logs Insights (agregado, mais legível)
aws logs start-query \
  --log-group-name /aws/lambda/ai-r-coffee-api \
  --start-time $(($(date +%s)-3600)) \
  --end-time $(date +%s) \
  --query-string 'filter @type = "REPORT" | parse @message "Init Duration: * ms" as init | stats min(init), avg(init), pct(init, 90), max(init) by bin(1h)' \
  --output text
```

**Interpretação dos campos REPORT:**
- `Init Duration` — tempo de inicialização do ambiente (equivale ao cold start para container e zip; é o valor a registrar).
- `Restore Duration` — aparece **somente** com SnapStart habilitado; espera-se ausente aqui (nenhuma Lambda usa SnapStart).
- `Duration` — tempo de execução do handler (não é cold start; é o tempo total da invocação, soma init + handler).
- `Memory Size` / `Max Memory Used` — para conferir se 2048 MB / 512 MB está sobredimensionado ou subdimensionado.

## 6. Riscos / pendências

- **Sem SnapStart na API** (container, 2048 MB, Spring Boot): cold start **medido em ~9,5 s** após re-deploy com o tuning JVM do `Dockerfile.lambda` (`-XX:TieredStopAtLevel=1 -XX:+UseSerialGC`) — antes ~10,0 s (init no teto de 10 s do Lambda, com `Status: timeout`). `provisioned concurrency` segue como opção **documentada** (não habilitada — custo), caso os ~9,5 s ainda sejam inaceitáveis.
- **Tudo aponta para `$LATEST`**: qualquer deploy substitui o comportamento em produção sem alias/blue-green. Risco de rollback trabalhoso.
- **`PreSignUpTrigger` com defaults** (128 MB / 3 s) — inline e trivial, baixo risco, mas vale documentar.
- **`/{proxy+}` ANY** expõe toda a superfície da API no mesmo gateway; o `/webhook/stripe` depende do `permitAll` do Spring Security (assinatura validada) — risco de má configuração de assinatura afeta checkout.
- **Branch**: o mapeamento desta Fase 0 foi consolidado na branch `main` (a antiga `fix/feedback-avaliacao` foi integrada).
