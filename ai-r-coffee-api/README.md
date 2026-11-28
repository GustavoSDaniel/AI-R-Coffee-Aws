# API Backend — AI/R Coffee

Backend (BFF) da loja de café, acessórios e brindes do projeto **AI/R Fellowship**. A aplicação expõe uma API REST em **Spring Boot** responsável pelo catálogo (categorias e produtos), pela gestão de usuários sincronizada com o **Amazon Cognito**, pela geração de sessões de pagamento no **Stripe** e pelo fluxo de pedidos pós-pagamento (webhook → SNS).

> ⚠️ Documentação gerada a partir do código real do repositório (`Controllers`, `Services`, `Repositories`, `pom.xml` e `application.yaml`).

---

## 1. Visão geral

| Item | Valor |
|------|-------|
| Linguagem | Java 21 |
| Framework | Spring Boot 4.1.1 |
| Banco de dados | Amazon DynamoDB (single-table, Enhanced Client — AWS SDK v2) |
| Identidade / autenticação | Amazon Cognito (OAuth 2.0 / OpenID Connect, grupos `ADMIN`/`CONSUMER`) |
| Gateway de pagamento | Stripe (Checkout Sessions + webhook) |
| Eventos | Amazon SNS (publicação de "pagamento confirmado") |
| Documentação da API | springdoc-openapi (Swagger UI) |
| Porta da API | `7070` (local) / `8080` (na Lambda via Web Adapter) |
| Empacotamento | Container image (AWS Lambda Web Adapter) |

A API roda como uma **única Lambda** atrás de um API Gateway HTTP. O `Dockerfile.lambda` empacota o Spring Boot com o **AWS Lambda Web Adapter** — alternativa ao `aws-serverless-java-container`, incompatível com Spring Boot 4.

---

## 2. Tecnologias

Dependências relevantes no `pom.xml`:

| Dependência | Finalidade |
|-------------|------------|
| `software.amazon.awssdk:dynamodb-enhanced` | Persistência via DynamoDB Enhanced Client (sem JPA/JDBC) |
| `software.amazon.awssdk:sns` | Publicação de eventos no tópico `orders` |
| `software.amazon.awssdk:ssm` | Leitura dos segredos do Stripe no SSM Parameter Store |
| `spring-boot-starter-webmvc` | Camada REST (controllers, JSON, serialização) |
| `spring-boot-starter-validation` | Validação de DTOs com Bean Validation |
| `spring-boot-starter-security` | Segurança da aplicação |
| `spring-boot-starter-oauth2-resource-server` | Validação de JWT como *resource server* (Cognito) |
| `spring-boot-data-commons` | `Page`/`Pageable` sem o starter JPA |
| `springdoc-openapi-starter-webmvc-ui` (3.1.0) | Swagger UI + OpenAPI |
| `stripe-java` (33.3.0) | SDK do Stripe |

Detalhes relevantes:

- **Java 21** com `--enable-preview` no `maven-compiler-plugin`.
- **Virtual threads habilitadas** (`spring.threads.virtual.enabled: true`).
- **o modelo de dados é definido no CDK** —  (tabela + GSI) e o acesso usa o DynamoDB Enhanced Client.

---

## 3. Endpoints

Todas as rotas de domínio estão sob `/api/v1`; o webhook do Stripe fica em `/webhook/stripe`. Swagger UI em `/swagger-ui.html`, OpenAPI JSON em `/v3/api-docs`.

### 3.1 Usuários — `/api/v1/users`

| Método | Rota | Acesso | Descrição |
|--------|------|--------|-----------|
| `GET` | `/api/v1/users/me` | Autenticado | Retorna o usuário logado (extraído do JWT Cognito); cria o registro local se ainda não existir |
| `GET` | `/api/v1/users/{id}` | `ADMIN` | Busca usuário pelo `UUID` |
| `GET` | `/api/v1/users/email?email=` | `ADMIN` | Busca usuário pelo e-mail |
| `GET` | `/api/v1/users?name=&page=&size=&sort=` | `ADMIN` | Lista paginada de usuários, com filtro por nome |
| `PATCH` | `/api/v1/users/{id}/activate` | `ADMIN` | Ativa um usuário |
| `PATCH` | `/api/v1/users/{id}/disable` | `ADMIN` | Desativa um usuário |

### 3.2 Categorias — `/api/v1/categories`

| Método | Rota | Acesso | Descrição |
|--------|------|--------|-----------|
| `POST` | `/api/v1/categories` | `ADMIN` | Cria categoria (`name`, `description`) |
| `GET` | `/api/v1/categories/all?name=` | `ADMIN` | Lista todas as categorias (filtro por nome) |
| `GET` | `/api/v1/categories/active?name=` | Público | Lista categorias ativas (filtro por nome) |
| `GET` | `/api/v1/categories/inactive?name=` | `ADMIN` | Lista categorias inativas (filtro por nome) |
| `PATCH` | `/api/v1/categories/{id}/activate` | `ADMIN` | Ativa uma categoria |
| `PATCH` | `/api/v1/categories/{id}/disable` | `ADMIN` | Desativa uma categoria |

### 3.3 Produtos — `/api/v1/products`

| Método | Rota | Acesso | Descrição |
|--------|------|--------|-----------|
| `POST` | `/api/v1/products/{categoryId}` | `ADMIN` | Cria produto vinculado à categoria |
| `GET` | `/api/v1/products/{id}` | Público | Busca **produto ativo** pelo `UUID` |
| `GET` | `/api/v1/products/all?name=&page=&size=&sort=` | `ADMIN` | Lista todos os produtos (paginado, filtro por nome) |
| `GET` | `/api/v1/products/active?page=` | Público | Lista produtos ativos (paginado) |
| `GET` | `/api/v1/products/search?name=` | Público | Busca resumo (`id`, `name`, `imageUrl`) dos produtos ativos |
| `GET` | `/api/v1/products/inactive?name=` | `ADMIN` | Lista resumo dos produtos inativos |
| `GET` | `/api/v1/products/{categoryId}/category-product?page=` | Público | Produtos ativos de uma categoria |
| `PATCH` | `/api/v1/products/{id}/activate` | `ADMIN` | Ativa um produto |
| `PATCH` | `/api/v1/products/{id}/disable` | `ADMIN` | Desativa um produto |

### 3.4 Checkout — `/api/v1/checkout`

| Método | Rota | Acesso | Descrição |
|--------|------|--------|-----------|
| `POST` | `/api/v1/checkout/session` | Autenticado | Valida itens/estoque, cria a *Checkout Session* no Stripe, grava o pedido `PENDING` e retorna a URL de pagamento |

**Corpo** (`CheckoutRequest`):

```json
{
  "items": [
    { "productId": "uuid-do-produto", "quantity": 2 }
  ]
}
```

**Resposta**:

```json
{ "url": "https://checkout.stripe.com/..." }
```

O `orderId` (UUID) é gerado **antes** da sessão e embutido como `client_reference_id` do Stripe; a URL de sucesso carrega `order_id` para a página `checkout/sucesso.html` consultar o status real.

### 3.5 Pedidos — `/api/v1/orders`

| Método | Rota | Acesso | Descrição |
|--------|------|--------|-----------|
| `GET` | `/api/v1/orders/{orderId}` | Autenticado (dono) | Retorna o pedido com status (`PENDING`/`PAID`/`CANCELLED`/`FAILED`), total e itens |

Somente o **dono** do pedido (via `sub` do JWT) consegue consultá-lo; outros usuários recebem `404`.

### 3.6 Webhook do Stripe — `/webhook/stripe`

| Método | Rota | Acesso | Descrição |
|--------|------|--------|-----------|
| `POST` | `/webhook/stripe` | Público (assinatura) | Valida a assinatura `Stripe-Signature` e publica `checkout.session.completed` no tópico SNS `orders` |

O corpo é lido como **String bruta** (sem desserialização) para a validação da assinatura via `Webhook.constructEvent`.

---

## 4. Fluxo de segurança (JWT via Cognito)

A aplicação atua como **OAuth 2.0 Resource Server**: ela não autentica o usuário, apenas **valida o token JWT** emitido pelo Cognito.

```
 Cliente (frontend)  ── 1. login no Cognito → access token (JWT)
      │
      ▼
 Requisição à API  (Authorization: Bearer <jwt>)
      │
      ▼
 Spring Security (oauth2ResourceServer.jwt)
      │  2. valida assinatura (JWKS) e issuer (COGNITO_ISSUER_URI)
      ▼
 JwtAuthenticationConverter
      │  3. lê a claim `cognito:groups` (ADMIN/CONSUMER)
      │     → mapeia para ROLE_ADMIN / ROLE_CONSUMER
      ▼
 Autorização por rota (authorizeHttpRequests)
```

Pontos de configuração (`SecurityConfig`):

- **Sessão:** `SessionCreationPolicy.STATELESS` — sem estado no servidor.
- **CSRF:** desabilitado (API stateless autenticada por token).
- **CORS:** habilitado, origens definidas por `API_CORS_ALLOWED_ORIGINS` (lista separada por vírgula) aplicada às rotas `/api/**`.
- **Validação do JWT:** `issuer-uri` → `COGNITO_ISSUER_URI`.
- **Extração de roles** (`JwtAuthenticationConverter`): lê `cognito:groups` e prefixa `ROLE_` (ex.: `ADMIN` → `ROLE_ADMIN`).
- **Rotas públicas:** Swagger/OpenAPI, catálogo (`products/active`, `categories/active`, etc.) e o webhook do Stripe (validado por assinatura, não por JWT).

**Sincronização de usuários** (`UserService.getOrCreateCurrentUser`): no `GET /users/me`, a API extrai do JWT o `sub`, o `email` e o `cognito:username`, e o grupo (`cognito:groups`) para a role. Se não existir registro local com aquele `sub`, cria um novo `User` no DynamoDB. *(Nota: o campo de origem ainda se chama `keycloakId` no modelo — legado do projeto original — mas armazena o `sub` do Cognito.)*

---

## 5. Modelo de dados (DynamoDB single-table)

O schema físico é definido no CDK (`infra/lib/database-stack.ts`): uma única tabela `ai-r-coffee`, on-demand, com GSI invertido `GSI1` (`GSI1PK`/`GSI1SK`). O acesso é feito pelo `DynamoDbEnhancedClient` mapeando a classe `TableItem`.

| Entidade | PK | SK | GSI1PK | GSI1SK |
|----------|----|----|--------|--------|
| Categoria | `CAT#<id>` | `META` | — | — |
| Produto | `CAT#<categoryId>` | `PROD#<id>` | `PROD#<id>` | `CAT#<categoryId>` |
| Usuário | `USER#<sub>` | `META` | `EMAIL#<email>` | `USER#<sub>` |
| Pedido | `USER#<sub>` | `ORDER#<id>` | `ORDER#<id>` | `USER#<sub>` |
| Item do pedido | `ORDER#<id>` | `ITEM#<productId>` | — | — |

- O discriminador `itemType` (`CATEGORY`, `PRODUCT`, `USER`, `ORDER`, `ORDER_ITEM`) distingue os itens na mesma tabela.
- O `GSI1` invertido habilita buscas pelo "outro lado" (produto por id, usuário por e-mail, pedido por id) sem `Scan`.
- A entidade `User` é **opcional** do ponto de vista de autorização — o `sub` do Cognito já autentica/autoriza — e é sincronizada para fins administrativos.

---

## 6. Variáveis de ambiente

### 6.1 AWS / DynamoDB

| Variável | Padrão | Descrição |
|----------|--------|-----------|
| `AWS_REGION` | `us-east-1` | Região AWS (DynamoDB, SNS, SSM) |
| `DYNAMODB_TABLE_NAME` | `ai-r-coffee` | Nome da tabela single-table |
| `ORDERS_TOPIC_ARN` | *(vazio)* | ARN do tópico SNS de pedidos; sem ele, a publicação é um no-op (útil em dev) |

### 6.2 Cognito / JWT

| Variável | Padrão | Descrição |
|----------|--------|-----------|
| `COGNITO_ISSUER_URI` | `https://cognito-idp.us-east-1.amazonaws.com/us-east-1_placeholder` | Issuer usado para validar o JWT |

### 6.3 Stripe (segredos no SSM)

A chave e o webhook secret **não são** variáveis de ambiente em produção — são lidos do **SSM Parameter Store** em runtime via `SecretsProvider` (fallback: variável de ambiente, útil em dev).

| Variável | Padrão | Descrição |
|----------|--------|-----------|
| `STRIPE_SECRET_KEY` | *(vazio)* | Chave secreta do Stripe (fallback de dev) |
| `STRIPE_WEBHOOK_SECRET` | *(vazio)* | Webhook secret do Stripe (fallback de dev) |
| `STRIPE_SECRET_KEY_PARAM` | `/ai-r-coffee/stripe/secret-key` | Nome do parâmetro SSM da chave |
| `STRIPE_WEBHOOK_SECRET_PARAM` | `/ai-r-coffee/stripe/webhook-secret` | Nome do parâmetro SSM do webhook secret |
| `FRONTEND_URL` | `http://localhost:3000` | URL base do frontend (rotas de sucesso/cancelamento) |

### 6.4 CORS

| Variável | Padrão | Descrição |
|----------|--------|-----------|
| `API_CORS_ALLOWED_ORIGINS` | *(vazio)* | Origens permitidas, separadas por vírgula |

---

## 7. Como rodar a API

### 7.1 Localmente (dev)

```bash
cd ai-r-coffee-api
./mvnw spring-boot:run
```

Para exercitar catálogo sem AWS, os dados são buscados no DynamoDB — aponte `DYNAMODB_TABLE_NAME`/`AWS_REGION` para um ambiente com a tabela criada (via `cdk deploy`) ou use credenciais locais. A API sobe em `http://localhost:7070`.

### 7.2 Imagem da Lambda

```bash
cd ai-r-coffee-api
docker build -f Dockerfile.lambda -t ai-r-coffee-api .
```

O deploy real é feito pelo CDK (`ApiStack`), que constrói a imagem a partir de `Dockerfile.lambda` (AWS Lambda Web Adapter, `PORT=8080`).

---

## 8. Estrutura do projeto

```
src/main/java/com/gustavosdaniel/aircoffeeapi/
├── App.java                         # Classe principal (SpringApplication)
├── config/
│   ├── SecurityConfig.java          # Segurança, CORS, extração de roles (Cognito)
│   ├── StripeConfig.java            # Configura a chave do Stripe (via SecretsProvider)
│   ├── SecretsProvider.java         # Lê segredos do SSM (fallback: env)
│   ├── DynamoDbConfig.java          # Clientes DynamoDB (Enhanced Client)
│   └── OpenApiConfig.java           # Swagger/OpenAPI
├── controller/
│   ├── UserController.java
│   ├── CategoryController.java
│   ├── ProductController.java
│   ├── CheckoutController.java
│   ├── OrderController.java         # GET /orders/{orderId}
│   ├── StripeWebhookController.java # POST /webhook/stripe
│   └── openApi/                     # Interfaces com anotações Swagger
├── domain/
│   ├── dto/request/                 # DTOs de entrada (records)
│   ├── dto/response/                # DTOs de saída (records)
│   ├── enums/                       # UserRole, UnitMeasure, OrderStatus
│   ├── mapping/                     # Mappers entidade ↔ DTO
│   └── po/                          # TableItem + entidades de domínio
├── exception/
│   ├── *.java                       # Exceções de negócio
│   └── handler/                     # GlobalExceptionHandler + ProblemType
├── repository/                      # Repositories DynamoDB (Category, Product, User, Order)
└── service/                         # Regras de negócio (Checkout, Webhook, Order, SnsPublisher…)

src/main/resources/
├── application.yaml                 # Config principal
└── application-docker.yaml          # Overrides do perfil "docker"
```

---

## 9. Tratamento de erros

O `GlobalExceptionHandler` (`@RestControllerAdvice`) padroniza as respostas de erro usando **RFC 7807** (`ProblemDetail`):

```json
{
  "type": "urn:ai-r-coffee:...",
  "title": "...",
  "status": 400,
  "detail": "...",
  "timestamp": "...",
  "invalid_fields": { "campo": "mensagem" }
}
```

| Exceção | HTTP | `type` |
|---------|------|--------|
| `BusinessRuleException` | 422 | `urn:ai-r-coffee:regra-de-negocio` |
| `MethodArgumentNotValidException` | 400 | `urn:ai-r-coffee:erro-de-validacao` |
| `NameExistException` | 409 | `urn:ai-r-coffee:nome-existe` |
| `CategoryNotFoundException` | 404 | `urn:ai-r-coffee:category-not-found` |
| `ProductNotFoundException` | 404 | `urn:ai-r-coffee:product-not-found` |
| `UserNotFoundException` | 404 | `urn:ai-r-coffee:user-not-found` |
| `OrderNotFoundException` | 404 | `urn:ai-r-coffee:order-not-found` |

---

## 10. Infraestrutura e deploy

- **Produção:** a API é uma **Lambda** (container image via AWS Lambda Web Adapter) atrás de um **API Gateway HTTP**, provisionada pelo CDK (`infra/lib/api-stack.ts`).
- **Permissões (least-privilege):** leitura/escrita no DynamoDB, publicação no tópico SNS de pedidos, `ssm:GetParameter` + `kms:Decrypt` para os segredos do Stripe.
- **Segredos:** ficam no **SSM Parameter Store** (`SecureString`), nunca no código nem em variáveis de ambiente da Lambda.
- **Consumidores de evento:** `confirm-order` e `send-email` vivem num módulo separado (`order-consumers/`), fora desta aplicação.
