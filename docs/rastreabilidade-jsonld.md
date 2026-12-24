# Rastreabilidade do JSON-LD (Product + Offer)

> Fonte da verdade: `frontend/products.json` (catálogo real da loja — mesmo dado semeado no
> DynamoDB via `infra/lib/api-stack.ts`, `seedData()`, linhas 160–191) e o catálogo vivo da API
> (`GET https://p4idctps18.execute-api.us-east-1.amazonaws.com/api/v1/products/active`, HTTP 200,
> `totalElements = 25`). Imagens validadas com `curl -I` (todas respondem `200 image/jpeg`).
>
> Domínio público da loja: **https://d2mk8vsha3k8r9.cloudfront.net/**.

## Estrutura do JSON-LD usado

```json
{
  "@context": "https://schema.org/",
  "@type": "Product",
  "name": "<name do catálogo>",
  "description": "<description do catálogo>",
  "image": "<DOMINIO>/<imageUrl do catálogo>",
  "url": "<DOMINIO>/produto/<slug>.html",
  "offers": {
    "@type": "Offer",
    "price": "<price como string, ex. \"16.50\">",
    "priceCurrency": "BRL",
    "availability": "https://schema.org/InStock",
    "url": "<DOMINIO>/produto/<slug>.html"
  }
}
```

## Atributos e suas fontes exatas

| Atributo JSON-LD | Valor | Fonte exata (campo do catálogo) | Observação |
|---|---|---|---|
| `@type` (Product) | `"Product"` | Padrão schema.org (esqueleto adotado) | Fixo. |
| `name` | nome do produto | `products.json` → `content[].name` | Texto idêntico ao `<h1>`/`<title>` da página. |
| `description` | descrição do produto | `products.json` → `content[].description` | Texto idêntico ao parágrafo da página. |
| `image` | `https://d2mk8vsha3k8r9.cloudfront.net/<imageUrl>` | `products.json` → `content[].imageUrl` | URL absoluta; `imageUrl` do catálogo é relativa (`assets/img/imgN.jpg`). Testada `200 image/jpeg`. |
| `url` | `https://d2mk8vsha3k8r9.cloudfront.net/produto/<slug>.html` | Derivado de `content[].name` (slug) + `DOMINIO` | Igual ao `<link rel="canonical">`. |
| `offers.@type` | `"Offer"` | Padrão schema.org (esqueleto adotado) | Fixo. |
| `offers.price` | string `"16.50"` etc. | `products.json` → `content[].price` | Formatado com ponto e sem símbolo (regra 4). `quantity` **não** é preço/peso. |
| `offers.priceCurrency` | `"BRL"` | `frontend/js/config.js` → `CONFIG.currency = 'BRL'` | Moeda da loja. |
| `offers.availability` | `https://schema.org/InStock` | `products.json` → `content[].quantity` (`> 0` → `InStock`) | `quantity` é **estoque** (decide InStock/OutOfStock; não aparece no JSON-LD). Todos têm estoque `> 0`. |
| `offers.url` | `https://d2mk8vsha3k8r9.cloudfront.net/produto/<slug>.html` | Idem `url` | Oferta aponta para a página canônica. |

## Campos omitidos (sem fonte — regra 2)

`aggregateRating`, `review`, `gtin`, `mpn`, `sku`, `weight`, `brand`,
`priceValidUntil`, `shippingDetails`, `hasMerchantReturnPolicy` — **não existem** na
ficha/catálogo/modelo, portanto foram **omitidos** (não inventados).

## Mapa produto → slug → preço → imagem

| Nome | slug (`.html`) | preço (string) | imagem (`assets/img/`) |
|---|---|---|---|
| Cappuccino de Avelã | `cappuccino-de-avela` | `16.50` | `img1.jpg` |
| Flat White Australiano | `flat-white-australiano` | `15.90` | `img2.jpg` |
| Cold Brew Artesanal | `cold-brew-artesanal` | `18.00` | `img3.jpg` |
| Mocha Chocolate Belga | `mocha-chocolate-belga` | `19.90` | `img4.jpg` |
| Irish Coffee Clássico | `irish-coffee-classico` | `28.90` | `img7.jpg` |
| Matcha Latte | `matcha-latte` | `18.50` | `img8.jpg` |
| Prensa Francesa de Vidro | `prensa-francesa-de-vidro` | `149.90` | `img9.jpg` |
| Chaleira Bico de Ganso Inox | `chaleira-bico-de-ganso-inox` | `220.00` | `img10.jpg` |
| Moedor Manual de Cerâmica | `moedor-manual-de-ceramica` | `189.90` | `img11.jpg` |
| Balança Digital com Timer | `balanca-digital-com-timer` | `115.00` | `img12.jpg` |
| Copo Térmico Parede Dupla | `copo-termico-parede-dupla` | `85.00` | `img13.jpg` |
| Filtro Hario V60 Vidro | `filtro-hario-v60-vidro` | `135.00` | `img14.jpg` |
| Tamper 58mm Madeira Nobre | `tamper-58mm-madeira-nobre` | `160.00` | `img15.jpg` |
| Jarra Leiteira Pitcher | `jarra-leiteira-pitcher` | `75.00` | `img16.jpg` |
| Aeropress Original | `aeropress-original` | `320.00` | `img17.jpg` |
| Kit Filtros de Papel (100un) | `kit-filtros-de-papel-100un` | `35.00` | `img18.jpg` |
| Pelúcia Grão de Café Kawaii | `pelucia-grao-de-cafe-kawaii` | `65.00` | `img19.jpg` |
| Caneca Capivara Barista | `caneca-capivara-barista` | `55.00` | `img20.jpg` |
| Pin de Metal Latte Art | `pin-de-metal-latte-art` | `25.00` | `img21.jpg` |
| Ecobag Powered by Coffee | `ecobag-powered-by-coffee` | `45.00` | `img22.jpg` |
| Colherzinha Pata de Gato | `colherzinha-pata-de-gato` | `18.90` | `img23.jpg` |
| Chaveiro Mini Prensa Francesa | `chaveiro-mini-prensa-francesa` | `22.00` | `img24.jpg` |
| Vela Aromática Vanilla Latte | `vela-aromatica-vanilla-latte` | `79.90` | `img25.jpg` |
| Adesivos Fofos de Cafeteria | `adesivos-fofos-de-cafeteria` | `15.00` | `img26.jpg` |
| Garrafa Térmica Gatinho 300ml | `garrafa-termica-gatinho-300ml` | `89.90` | `img27.jpg` |
