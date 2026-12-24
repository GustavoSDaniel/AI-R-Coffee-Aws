#!/usr/bin/env bash
# Smoke test dos endpoints públicos da API AI/R Coffee.
#
# Uso:
#   API_BASE_URL=https://<api-id>.execute-api.us-east-1.amazonaws.com bash scripts/smoke-test.sh
#
# Cobertura (sem credenciais):
#   - Catálogo público + Swagger/OpenAPI   -> 200
#   - Checkout e pedidos SEM token         -> 401
#   - Webhook com assinatura inválida      -> 400
# Exige manual (fora deste script): login (Cognito), pagamento (cartão de teste
# do Stripe) e a confirmação PENDING -> PAID.
set -uo pipefail

BASE="${API_BASE_URL:-}"
if [[ -z "$BASE" ]]; then
  echo "Defina API_BASE_URL (ex.: https://<api-id>.execute-api.us-east-1.amazonaws.com)" >&2
  exit 2
fi

PASS=0; FAIL=0

check() { # check "<descricao>" <esperado> <codigo-real>
  local desc="$1" expected="$2" actual="$3"
  if [[ "$actual" == "$expected" ]]; then
    printf 'ok    %-34s %s\n' "$desc" "$actual"; PASS=$((PASS+1))
  else
    printf 'FALHA %-34s esperado=%s obtido=%s\n' "$desc" "$expected" "$actual"; FAIL=$((FAIL+1))
  fi
}

code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }

echo "== Públicos (esperado 200) =="
check "Swagger UI (/swagger-ui/index.html)" 200 "$(code "$BASE/swagger-ui/index.html")"
check "OpenAPI JSON (/v3/api-docs)"         200 "$(code "$BASE/v3/api-docs")"
check "Categorias ativas"                   200 "$(code "$BASE/api/v1/categories/active")"
check "Produtos ativos"                     200 "$(code "$BASE/api/v1/products/active")"
check "Busca de produtos"                   200 "$(code "$BASE/api/v1/products/search")"

echo "== Protegidos sem token (esperado 401) =="
check "Checkout POST sem token" 401 "$(code -X POST -H 'Content-Type: application/json' -d '{"items":[]}' "$BASE/api/v1/checkout/session")"
check "Pedido GET sem token"    401 "$(code "$BASE/api/v1/orders/00000000-0000-0000-0000-000000000000")"

echo "== Webhook (esperado 400 com assinatura inválida) =="
check "Webhook assinatura inválida" 400 "$(code -X POST -H 'Stripe-Signature: t=1,v1=invalido' -d '{}' "$BASE/webhook/stripe")"

echo "----"
echo "Resultado: $PASS ok, $FAIL falha(s)"
exit $(( FAIL > 0 ))
