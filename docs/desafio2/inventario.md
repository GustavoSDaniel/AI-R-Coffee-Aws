# Inventário do catálogo — campos e fichas técnicas (Desafio 2)

> Base factual do enriquecimento. A **única fonte de verdade** de cada produto é
> a sua ficha (nome, descrição, categoria, preço e unidade de medida). Nada além
> disso existe no catálogo — não há origem, notas sensoriais, certificação, peso,
> alérgenos ou composição nutricional. O modelo é **proibido** de inventar esses
> campos.

## 1. Fontes e campos do produto

| Fonte | Uso |
|---|---|
| `frontend/products.json` | catálogo carregado pelo frontend (vitrine/busca). |
| `infra/lib/api-stack.ts` (seed) | o mesmo catálogo gravado no DynamoDB no deploy. |

Campos de cada produto (idênticos nas duas fontes, exceto `active`, que só existe
no JSON do frontend):

| Campo | Tipo | Notas |
|---|---|---|
| `id` | UUID | PK lógica (`SK = PROD#<id>`). |
| `categoryId` | UUID | `PK = CAT#<categoryId>`. |
| `name` | string | fonte factual. |
| `description` | string | fonte factual. |
| `price` | número (JSON) / string (seed) | normalizado p/ string com 2 casas no enriquecimento. |
| `quantity` | número | **placeholder `999999`** — não é dado factual; ignorado. |
| `unitMeasure` | `UN` \| `KIT` | fonte factual. |
| `imageUrl` | string | caminho do asset. |
| `active` | boolean | só no JSON do frontend. |

### Categorias (IDs fixos do seed — `infra/lib/api-stack.ts:228-235`)

| ID | Nome |
|---|---|
| `0cc5fb9e-93a6-4251-ac87-0ba755d729d2` | Café |
| `6356afbf-81b4-4322-8f04-d2fa86a44176` | Acessórios |
| `a53f6849-37eb-4450-a7ca-dd00a22b68f9` | Lifestyle |

## 2. O que **não** existe na ficha (proibido inventar)

origem/região, notas sensoriais, certificação/selo, **peso**, **capacidade/volume**
(quando não citado), **dimensão**, alérgenos, ingredientes, composição, prazo de
validade, estoque. A única unidade real é `UN`/`KIT`; números só os que aparecem
literalmente no nome/descrição.

## 3. Contrato de `atributos` do enriquecimento

Chaves fixas (o grounding só aceita valores fundamentados na ficha):

| Chave | Regra |
|---|---|
| `categoria` | sempre = nome da categoria da ficha. |
| `unidadeMedida` | sempre = `UN` ou `KIT`. |
| `preco` | sempre = preço da ficha (2 casas). |
| `material` | material citado na ficha, senão `null`. |
| `capacidade` | volume/medida citada na ficha, senão `null`. |
| `origem`, `peso`, `notasSensoriais`, `certificacao`, `alergenos` | sempre `null`. |

## 4. Fichas (25 produtos)

> "Dados factuais extraíveis" = números e materiais presentes no nome/descrição;
> são exatamente os que o grounding permite citar.

| # | Produto | Categoria | Preço | Un. | Dados factuais extraíveis |
|---|---|---|---|---|---|
| 1 | Cappuccino de Avelã | Café | 16.50 | UN | — |
| 2 | Flat White Australiano | Café | 15.90 | UN | — |
| 3 | Cold Brew Artesanal | Café | 18.00 | UN | `18` (horas) |
| 4 | Mocha Chocolate Belga | Café | 19.90 | UN | — |
| 5 | Irish Coffee Clássico | Café | 28.90 | UN | — |
| 6 | Matcha Latte | Café | 18.50 | UN | — |
| 7 | Prensa Francesa de Vidro | Acessórios | 149.90 | UN | `600` (ml); vidro borossilicato |
| 8 | Chaleira Bico de Ganso Inox | Acessórios | 220.00 | UN | `60` (V60); inox |
| 9 | Moedor Manual de Cerâmica | Acessórios | 189.90 | UN | cerâmica |
| 10 | Balança Digital com Timer | Acessórios | 115.00 | UN | `0.1` (g) |
| 11 | Copo Térmico Parede Dupla | Acessórios | 85.00 | UN | `4` (h) |
| 12 | Filtro Hario V60 Vidro | Acessórios | 135.00 | UN | `60` (V60); vidro |
| 13 | Tamper 58mm Madeira Nobre | Acessórios | 160.00 | UN | `58` (mm); inox, madeira |
| 14 | Jarra Leiteira Pitcher | Acessórios | 75.00 | UN | `350` (ml); inox |
| 15 | Aeropress Original | Acessórios | 320.00 | UN | — |
| 16 | Kit Filtros de Papel (100un) | Acessórios | 35.00 | KIT | `100` (un); papel |
| 17 | Pelúcia Grão de Café Kawaii | Lifestyle | 65.00 | UN | `20` (cm) |
| 18 | Caneca Capivara Barista | Lifestyle | 55.00 | UN | cerâmica |
| 19 | Pin de Metal Latte Art | Lifestyle | 25.00 | UN | metal |
| 20 | Ecobag Powered by Coffee | Lifestyle | 45.00 | UN | algodão |
| 21 | Colherzinha Pata de Gato | Lifestyle | 18.90 | UN | inox, cerâmica |
| 22 | Chaveiro Mini Prensa Francesa | Lifestyle | 22.00 | UN | — |
| 23 | Vela Aromática Vanilla Latte | Lifestyle | 79.90 | UN | `30` (horas); cera de soja |
| 24 | Adesivos Fofos de Cafeteria | Lifestyle | 15.00 | KIT | `15` (adesivos) |
| 25 | Garrafa Térmica Gatinho 300ml | Lifestyle | 89.90 | UN | `300` (ml) |

## 5. Busca atual (contexto)

A busca do frontend hoje é **somente por `name`** (Scan + `.contains`). O
enriquecimento fornece `termosDeBusca`, `resumoCurto` e `descricaoGeo` para a
busca semântica/lexical do Desafio 2 — sem alterar a fonte factual.
