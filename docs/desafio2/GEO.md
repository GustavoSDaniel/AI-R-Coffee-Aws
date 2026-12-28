# GEO — catálogo achável por agentes de IA (Desafio 2)

> Gerador `npm run geo:build` + validador `npm run geo:validate`, no módulo `geo/`.
> Todo o conteúdo é derivado **exclusivamente** das fontes aprovadas:
> `frontend/products.json` (ficha técnica factual) + `data/enriched/<id>.json`
> (enriquecimento aprovado via Bedrock). **Nenhum campo é inventado** — o que não
> existe na ficha (origem, notas sensoriais, certificação, peso, alérgenos…)
> permanece ausente.

## 1. O que é gerado

| Artefato | Conteúdo |
|---|---|
| `frontend/produto/<slug>.html` (25) | `<h1>`, preço, texto de disponibilidade, tabela da **ficha técnica**, descrição (factual + enriquecida), **FAQ**; `<title>`, meta description (`resumoCurto`), `<link rel="canonical">`, Open Graph/Twitter e **JSON-LD em `@graph`** com `Product` + `Offer` + `BreadcrumbList` + `FAQPage`. |
| `frontend/categoria/<slug>.html` (3) | Lista de produtos da categoria com **`ItemList`** + `BreadcrumbList` em JSON-LD. |
| `frontend/sitemap.xml` | Home + 3 categorias + 25 produtos, **com `lastmod`**. |
| `frontend/robots.txt` | Mantém a decisão anterior (quem entra) e o `Disallow: /checkout/` nos grupos permitidos, com a linha `Sitemap:`. |
| `frontend/llms.txt` | Resumo da loja + links para **categorias, produtos, catálogo e FAQ**. |
| `frontend/catalog.json` | Catálogo completo: `id, name, description, price, currency, availability, url, image, attributes`. |
| `frontend/index.html` (patch) | `Organization` + `WebSite` em JSON-LD e `<link rel="alternate" type="application/json">` para o `catalog.json`. |

Não há **manifesto UCP** no repositório (termo inexistente), portanto nenhum foi criado.

## 2. Fonte de cada campo (regra "sem fonte, não publica")

| Onde | Campo | Fonte |
|---|---|---|
| JSON-LD `Product.name` / `<h1>` | nome | `products.json → name` |
| JSON-LD `Product.description` / parágrafo | descrição | `products.json → description` |
| `Product.image` / `og:image` | imagem | `products.json → imageUrl` (absolutizada) |
| `Offer.price` | preço **texto com ponto** (`"16.50"`) | `products.json → price` (`toFixed(2)`) |
| `Offer.priceCurrency` | `"BRL"` | `frontend/js/config.js → currency` |
| `Offer.availability` | `InStock`/`OutOfStock` | `products.json → quantity` (`> 0`) e `active` |
| `additionalProperty` (ficha técnica) | Categoria, Unidade de medida, Material, Capacidade | `categoryName`, `unitMeasure` + `atributos.material/capacidade` (só quando não-`null`) |
| `FAQPage` (perguntas) | as 3 perguntas aprovadas | `data/enriched → perguntasFrequentes` |
| `BreadcrumbList` | Loja → categoria → produto | nomes das fontes acima |
| meta description | `resumoCurto` (≤160) | `data/enriched → resumoCurto` |

## 3. Como rodar

```bash
npm run geo:build      # regenera todos os artefatos (idempotente)
npm run geo:validate   # confere preço/estoque/JSON-LD/links; gera docs/desafio2/geo-validacao.md
npm test               # snapshot do gerador, escape/XSS e coerência preço/estoque
```

O validador, com `--remote`, além disso faz `HEAD` nas imagens publicadas e confere os
content-types (`llms.txt` → `text/plain`, `catalog.json` → `application/json`):

```bash
npm run geo:validate -- --remote
```

## 4. Idempotência e segurança

- **Idempotente**: rodar `geo:build` duas vezes com os mesmos dados gera byte a byte os
  mesmos arquivos. O bloco da home em `index.html` é delimitado por `<!-- geo:start/end -->`.
- **Escapes**: todo texto passa por `escapeHtml` (HTML) e o JSON-LD escapa `<` como `\u003c`
  (e `>`/`&`/U+2028/U+2029), de modo que um texto contendo `</script>` nunca quebra a página
  nem permite injeção.

## 5. Limitação (a documentar)

As páginas estáticas são um **retrato do catálogo no momento do build**. Quando o **preço** ou o
**estoque** de um produto mudar (no DynamoDB, via API/admin), as páginas **não se atualizam
sozinhas** — é preciso rodar `npm run geo:build` de novo e reimplantar o `frontend/`.

Caminho futuro (fora do escopo desta entrega): **regeneração automática via DynamoDB Streams** —
um stream na tabela `ai-r-coffee` dispararia uma Lambda que re-executa o gerador (ou um subconjunto
de páginas) sempre que um item `PRODUCT` mudar.

## 6. Validação manual (validator.schema.org)

O relatório `docs/desafio2/geo-validacao.md` indica 3 URLs para conferir manualmente em
https://validator.schema.org/: **produto**, **categoria** e **home**.
