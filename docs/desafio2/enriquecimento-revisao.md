# Revisão de Enriquecimento — Bedrock (dry-run)

> Modelo: `amazon.nova-micro-v1:0` · Região: `us-east-1` · Prompt: `prompts/enriquecimento.md` (v1.0.0)
>
> **Arquivo para revisão humana.** Confira, em cada produto, a fonte (ficha) × saída e o resultado do grounding. Nada foi gravado em DynamoDB nem em `data/enriched/`. Só rode `npm run enrich:apply` após seu **ok**.

| # | Produto | Zod | Grounding | Tokens (in/out) | Latência |
|---|---|---|---|---|---|
| 1 | Cappuccino de Avelã | OK | OK | 1476/525 | 3516 ms |
| 2 | Flat White Australiano | OK | OK | 1469/528 | 2653 ms |
| 3 | Cold Brew Artesanal | OK | OK | 1475/488 | 2271 ms |

## 1. Cappuccino de Avelã `(6493ebb8-e5e2-46c1-b05b-103f6b54d2e2)`

### Fonte (ficha técnica)

- **Nome:** Cappuccino de Avelã
- **Descrição:** Equilíbrio perfeito entre café, leite vaporizado, muita espuma e um toque artesanal de xarope de avelã.
- **Categoria:** Café · **Preço:** 16.50 · **Unidade:** UN

### Saída do modelo

```json
{
  "produtoId": "6493ebb8-e5e2-46c1-b05b-103f6b54d2e2",
  "resumoCurto": "Cappuccino de Avelã: equilíbrio perfeito entre café, leite vaporizado e xarope de avelã.",
  "descricaoGeo": "Experimente o Cappuccino de Avelã, um café com um equilíbrio perfeito entre o sabor do café, o leite vaporizado e a espuma cremosa.\n\nAdicione um toque artesanal com o nosso xarope de avelã para um café inesquecível.",
  "usosSugeridos": [
    "para café da manhã",
    "para um lanche",
    "para acompanhar um bolo",
    "para um momento de relaxamento"
  ],
  "termosDeBusca": [
    "cappuccino",
    "café com xarope de avelã",
    "café artesanal",
    "cappuccino de avelã",
    "café especial",
    "bebida de café"
  ],
  "perguntasFrequentes": [
    {
      "pergunta": "Qual o preço do Cappuccino de Avelã?",
      "resposta": "R$ 16,50"
    },
    {
      "pergunta": "Qual a unidade de medida do produto?",
      "resposta": "unidade"
    },
    {
      "pergunta": "Como é preparado o Cappuccino de Avelã?",
      "resposta": "com café, leite vaporizado e xarope de avelã"
    }
  ],
  "atributos": {
    "categoria": "Café",
    "unidadeMedida": "UN",
    "preco": "16.50",
    "material": null,
    "capacidade": null,
    "origem": null,
    "peso": null,
    "notasSensoriais": null,
    "certificacao": null,
    "alergenos": null
  },
  "metadados": {
    "geradoPorIA": true,
    "modeloId": "amazon.nova-micro-v1:0",
    "promptVersion": "1.0.0",
    "geradoEm": "2026-12-24T17:18:36.318Z"
  }
}
```

### Validação (Zod)

- ✅ Válido

### Grounding (números/unidades/atributos factuais)

- ✅ Fundamentado na ficha — nenhuma divergência.

### Uso de tokens

- Entrada: 1476 · Saída: 525 · Latência: 3516 ms

---

## 2. Flat White Australiano `(0bb5704d-c153-4f07-bc27-38a542ec781b)`

### Fonte (ficha técnica)

- **Nome:** Flat White Australiano
- **Descrição:** Para quem ama café forte. Microespuma de leite aveludada sobre um ristretto duplo.
- **Categoria:** Café · **Preço:** 15.90 · **Unidade:** UN

### Saída do modelo

```json
{
  "produtoId": "0bb5704d-c153-4f07-bc27-38a542ec781b",
  "resumoCurto": "Café forte com microespuma de leite aveludada sobre um ristretto duplo.",
  "descricaoGeo": "O Flat White Australiano é perfeito para os amantes de café forte. Apresenta uma microespuma de leite aveludada sobre um ristretto duplo, proporcionando um equilíbrio perfeito entre o sabor intenso do café e a suavidade do leite.\n\nIdeal para os momentos em que você busca um café com um toque especial.",
  "usosSugeridos": [
    "para café da manhã",
    "para acompanhar um bolo",
    "para um momento de relaxamento",
    "como bebida diária"
  ],
  "termosDeBusca": [
    "flat white",
    "café forte",
    "ristretto duplo",
    "microespuma de leite",
    "café com leite",
    "café artesanal"
  ],
  "perguntasFrequentes": [
    {
      "pergunta": "Qual é o preço do Flat White Australiano?",
      "resposta": "R$ 15,90"
    },
    {
      "pergunta": "Qual é a unidade de medida do produto?",
      "resposta": "UN"
    },
    {
      "pergunta": "Como é preparado o Flat White Australiano?",
      "resposta": "Microespuma de leite aveludada sobre um ristretto duplo."
    }
  ],
  "atributos": {
    "categoria": "Café",
    "unidadeMedida": "UN",
    "preco": "15.90",
    "material": null,
    "capacidade": null,
    "origem": null,
    "peso": null,
    "notasSensoriais": null,
    "certificacao": null,
    "alergenos": null
  },
  "metadados": {
    "geradoPorIA": true,
    "modeloId": "amazon.nova-micro-v1:0",
    "promptVersion": "1.0.0",
    "geradoEm": "2026-12-24T17:18:36.318Z"
  }
}
```

### Validação (Zod)

- ✅ Válido

### Grounding (números/unidades/atributos factuais)

- ✅ Fundamentado na ficha — nenhuma divergência.

### Uso de tokens

- Entrada: 1469 · Saída: 528 · Latência: 2653 ms

---

## 3. Cold Brew Artesanal `(44153c1a-cf09-42b1-be8c-dca5ba0b7c79)`

### Fonte (ficha técnica)

- **Nome:** Cold Brew Artesanal
- **Descrição:** Café extraído a frio por 18 horas. Refrescante, menos ácido e com notas intensas de chocolate amargo.
- **Categoria:** Café · **Preço:** 18.00 · **Unidade:** UN

### Saída do modelo

```json
{
  "produtoId": "44153c1a-cf09-42b1-be8c-dca5ba0b7c79",
  "resumoCurto": "Café extraído a frio por 18 horas, refrescante e com notas de chocolate amargo.",
  "descricaoGeo": "Experimente o Cold Brew Artesanal, um café extraído a frio por 18 horas para um sabor refrescante e menos ácido.\n\nSua preparação lenta confere notas intensas de chocolate amargo, proporcionando uma experiência única.",
  "usosSugeridos": [
    "para café da manhã",
    "como bebida diária",
    "para relaxar",
    "como opção saudável"
  ],
  "termosDeBusca": [
    "cold brew artesanal",
    "café extraído a frio",
    "café com chocolate",
    "bebida refrescante",
    "café menos ácido"
  ],
  "perguntasFrequentes": [
    {
      "pergunta": "Qual o preço do Cold Brew Artesanal?",
      "resposta": "R$ 18,00"
    },
    {
      "pergunta": "Qual a unidade de medida do produto?",
      "resposta": "UN"
    },
    {
      "pergunta": "Como é preparado o Cold Brew Artesanal?",
      "resposta": "extraído a frio por 18 horas"
    }
  ],
  "atributos": {
    "categoria": "Café",
    "unidadeMedida": "UN",
    "preco": "18.00",
    "material": null,
    "capacidade": null,
    "origem": null,
    "peso": null,
    "notasSensoriais": null,
    "certificacao": null,
    "alergenos": null
  },
  "metadados": {
    "geradoPorIA": true,
    "modeloId": "amazon.nova-micro-v1:0",
    "promptVersion": "1.0.0",
    "geradoEm": "2026-12-24T17:18:36.318Z"
  }
}
```

### Validação (Zod)

- ✅ Válido

### Grounding (números/unidades/atributos factuais)

- ✅ Fundamentado na ficha — nenhuma divergência.

### Uso de tokens

- Entrada: 1475 · Saída: 488 · Latência: 2271 ms

---

