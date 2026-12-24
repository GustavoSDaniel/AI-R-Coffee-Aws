# Roteiro de demonstração — AI/R Coffee (Fase 6)

Passo a passo curto para validar o fluxo de compra ponta a ponta no ambiente
implantado. Substitua os placeholders — **nunca** use senhas/e-mails reais no repositório.

## 0. Pré-requisitos

- Deploy feito: `cdk deploy --all -c alertEmail=seu-email@exemplo.com`.
- Capturar os outputs `SiteUrl` (loja), `ApiUrl` (base da API) e o `UserPoolId`.
- Stripe em **modo teste** com o webhook apontando para `https://<ApiUrl>/webhook/stripe`.

## 1. Criar usuário (Cognito)

```bash
USER_POOL_ID=$(aws cognito-idp list-user-pools --max-results 10 \
  --query 'UserPools[?Name==`ai-r-coffee-users`].Id' --output text)

aws cognito-idp admin-create-user \
  --user-pool-id "$USER_POOL_ID" \
  --username "seu-email@exemplo.com" \
  --user-attributes Name=email,Value="seu-email@exemplo.com" Name=email_verified,Value=true \
  --message-action SUPPRESS

aws cognito-idp admin-set-user-password \
  --user-pool-id "$USER_POOL_ID" \
  --username "seu-email@exemplo.com" \
  --password "SUA_SENHA_FORTE" \
  --permanent
```

(O cadastro também funciona pela própria loja no *managed login* — sem código de verificação.)

## 2. Login

Abra `SiteUrl` → **Entrar** → `seu-email@exemplo.com` / `SUA_SENHA_FORTE`
(managed login do Cognito, OIDC + PKCE).

## 3. Carrinho e checkout

1. Navegue pelo catálogo (fallback `products.json` + `GET /api/v1/products/active`).
2. Adicione itens e avance para o checkout.
3. No Stripe, use o cartão de teste que **sempre aprova**:

   `4242 4242 4242 4242` · validade futura (ex. `12/34`) · CVC qualquer.

## 4. PENDING → PAID e baixa de estoque

Ao confirmar o pagamento:

1. Stripe envia `checkout.session.completed` → webhook `/webhook/stripe`.
2. A API valida a assinatura e publica no SNS `orders`.
3. `confirm-order` marca o pedido `PAID` e **decrementa o estoque** (`TransactWriteItems`).

Confira: `GET /api/v1/orders/{orderId}` (autenticado) → `status: PAID`; no DynamoDB
(tabela `ai-r-coffee`) o `quantity` do produto caiu.

## 5. E-mail (atenção: SES em sandbox)

`send-email` envia a confirmação via SES. Em sandbox, o e-mail só chega a
destinatários **verificados**; use um e-mail verificado no SES ou peça acesso de
produção. Se falhar, a mensagem vai para a DLQ (o pedido já está `PAID`).

## 6. Onde ver logs e alarmes

| O quê | Onde |
|---|---|
| Logs da API | CloudWatch Logs `/aws/lambda/ai-r-coffee-api` |
| Logs confirm-order | `/aws/lambda/ai-r-coffee-confirm-order` |
| Logs send-email | `/aws/lambda/ai-r-coffee-send-email` |
| Acesso HTTP | `/aws/apigateway/ai-r-coffee-api` |
| Mensagens na DLQ | Alarmes `ai-r-coffee-dlq-*` → SNS `ai-r-coffee-alerts` (e-mail) |
| Custo | AWS Budgets (US$ 10/mês) |

## 7. Smoke test rápido (endpoints públicos)

```bash
API_BASE_URL="https://<seu-api-id>.execute-api.us-east-1.amazonaws.com" \
  bash scripts/smoke-test.sh
```
