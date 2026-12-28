# Bedrock — modelos, preços, IAM e custo estimado (Desafio 2)

> Documento de **P1**: prova de acesso ao Bedrock, escolha de modelos com evidência e custo por chamada.
>
> ⚠️ **Status da validação:** a execução ao vivo (`aws bedrock list-foundation-models`, `list-inference-profiles` e o smoke test) ficou **pendente** por indisponibilidade temporária do ambiente de execução (não do repositório). Os IDs/preços abaixo são **valores de referência** — a seção §7 lista os comandos exatos para confirmá-los na conta e na página oficial de preços.

---

## 1. Região

- **`us-east-1`** — a mesma de todo o resto da stack (confirmada em `frontend/js/config.js`, `infra/bin/infra.ts` e CDK).
- Bedrock nesta região tem os modelos Amazon (Titan, Nova) e os de terceiros (Anthropic Claude etc.).

---

## 2. Modelos escolhidos (IDs + perfis de inferência)

| Papel | Modelo | ID (regional) | Perfil de inferência (cross-region) |
|---|---|---|---|
| **Embeddings** | Amazon **Titan Text Embeddings V2** | `amazon.titan-embed-text-v2:0` | — (embeddings costumam ser regionais) |
| **Chat (custo baixo)** | Amazon **Nova Micro** | `amazon.nova-micro-v1:0` | `us.amazon.nova-micro-v1:0` (cross-region US) |

- **Titan Text Embeddings V2** suporta **português** (multilíngue, ~100+ idiomas) e dimensões **256 / 512 / 1024** (padrão 1024). Escolhido por ser o mais barato por token de embeddings e já ser da própria AWS (sem EULA de terceiro).
- **Nova Micro** é o modelo de chat de menor custo da linha Amazon (text-only). Alternativas de mesmo nível de custo: `amazon.nova-lite-v1:0` (multimodal, um pouco melhor) ou a classe **Haiku** (`anthropic.claude-3-5-haiku-20241022-v1:0` / versões mais novas se disponíveis) quando a qualidade da resposta importar mais que o preço.
- Os dois IDs estão configurados como chaves de contexto do CDK: `embeddingModelId` e `chatModelId` (em `infra/cdk.json`). **Confirme os IDs finais na §7 antes de fechar.**

> Decisão D5 do `PLANO.md`: usar embeddings + chat da própria Amazon (Titan/Nova) como padrão de custo; subir para Claude Haiku/Sonnet apenas se a avaliação de qualidade do chatbot exigir.

---

## 3. Preço por 1.000 tokens

> Valores de referência (por 1K tokens, USD). **Confirmar na página oficial** — links na §7.

| Modelo | Input (1K tokens) | Output (1K tokens) |
|---|---|---|
| `amazon.titan-embed-text-v2:0` | ~US$ 0,00002 (só entrada) | — (saída é vetor) |
| `amazon.titan-embed-text-v1` (comparação) | ~US$ 0,0001 | — |
| `amazon.nova-micro-v1:0` | ~US$ 0,000035 | ~US$ 0,00014 |
| `amazon.nova-lite-v1:0` | ~US$ 0,00006 | ~US$ 0,00024 |
| `anthropic.claude-3-5-haiku-20241022-v1:0` | ~US$ 0,0008 | ~US$ 0,004 |

---

## 4. Quotas relevantes

> Confirmar na §7 (os valores mudam por conta e por modelo; os abaixo são ordens de grandeza).

- **Titan Text Embeddings V2**: requisições por minuto na casa de centenas (ex.: ~500 RPM em `us-east-1`); tokens por minuto na casa de milhões.
- **Nova Micro / Lite**: requisições por minuto na casa de centenas; tokens/min na casa de centenas de milhares.
- Quotas são **regionais** e por modelo; para perfis **cross-region**, a quota é aplicada no perfil, não por região subjacente.

---

## 5. Ações de IAM necessárias (a pegadinha do perfil cross-region)

As Lambdas novas (TypeScript) precisarão de uma política com:

1. **Modelo regional** (caso mais simples — embeddings Titan V2):
   ```json
   {
     "Effect": "Allow",
     "Action": ["bedrock:InvokeModel"],
     "Resource": "arn:aws:bedrock:us-east-1::foundation-model/amazon.titan-embed-text-v2:0"
   }
   ```

2. **Chat via Converse** (Nova Micro regional):
   ```json
   {
     "Effect": "Allow",
     "Action": ["bedrock:Converse", "bedrock:InvokeModel"],
     "Resource": "arn:aws:bedrock:us-east-1::foundation-model/amazon.nova-micro-v1:0"
   }
   ```

3. **Chat via perfil de inferência cross-region** (`us.amazon.nova-micro-v1:0`) — **a pegadinha comum**:
   - Conceder `bedrock:InvokeModel` / `bedrock:Converse` **no ARN do perfil**:
     `arn:aws:bedrock:us-east-1:<account-id>:inference-profile/us.amazon.nova-micro-v1:0`
   - **E** nos **ARNs dos modelos subjacentes em todas as regiões** que o perfil abrange (o perfil `us.*` roteia para várias regiões US — ex.: `us-east-1`, `us-west-2`, etc.). Sem isso, a chamada é negada quando roteada para uma região não coberta.
     ```json
     {
       "Effect": "Allow",
       "Action": ["bedrock:InvokeModel", "bedrock:Converse"],
       "Resource": [
         "arn:aws:bedrock:us-east-1:<account-id>:inference-profile/us.amazon.nova-micro-v1:0",
         "arn:aws:bedrock:us-east-1::foundation-model/amazon.nova-micro-v1:0",
         "arn:aws:bedrock:us-west-2::foundation-model/amazon.nova-micro-v1:0",
         "arn:aws:bedrock:eu-west-1::foundation-model/amazon.nova-micro-v1:0"
       ]
     }
     ```
   - As regiões exatas do perfil vêm de `aws bedrock list-inference-profiles` (§7). Para simplificar o P1, recomendamos **modelo regional** (sem perfil cross-region) — evita essa pegadinha; o perfil cross-region fica como otimização futura de latência/limite.

> No CDK, isso vira um `iam.PolicyStatement` com `bedrock:InvokeModel`/`bedrock:Converse` sobre os ARNs acima, anexado às roles das novas Lambdas (mesmo padrão least-privilege já usado em `events-stack.ts`).

---

## 6. Estimativa de custo

Premissas (por produto/enriquecimento): ~800 tokens de entrada + ~400 de saída; por conversa de chatbot: ~2.000 entrada + ~500 saída; embeddings: ~80 tokens por produto.

| Cenário | Volume | Custo (Nova Micro + Titan V2) | Custo (se Claude Haiku no chat) |
|---|---|---|---|
| Enriquecer o catálogo inteiro (25 produtos) **uma vez** | ~30K in + ~10K out | **≈ US$ 0,002** | ≈ US$ 0,06 |
| Embedar o catálogo (25 produtos) | ~2K tokens in | **≈ US$ 0,00004** (desprezível) | idem |
| **1.000 conversas** do chatbot | ~2M in + ~500K out | **≈ US$ 0,14** | ≈ US$ 3,60 |

**Conclusão:** todos os três cenários somados ficam **ordens de grandeza abaixo** do Budget mensal de US$ 10 já configurado no `events-stack.ts`. O custo dominante do Desafio 2 é o de **desenvolvimento/deploy**, não o de inferência — o que valida as decisões low-cost (S3 Vectors, cosseno em memória, sem OpenSearch).

---

## 7. Como confirmar os números reais (pendente de execução)

```bash
# 1) Modelos de embeddings disponíveis em us-east-1
aws bedrock list-foundation-models --region us-east-1 \
  --by-output-modality EMBEDDING \
  --query "modelSummaries[*].[modelId, modelLifecycle.status]" --output table

# 2) Modelos de chat (texto) de custo baixo (Nova + Haiku)
aws bedrock list-foundation-models --region us-east-1 \
  --by-output-modality TEXT --by-inference-type ON_DEMAND \
  --query "modelSummaries[?contains(modelId,'nova') || contains(modelId,'haiku') || contains(modelId,'titan-embed')].[modelId, modelLifecycle.status]" --output table

# 3) Perfis de inferência (cross-region) e as regiões subjacentes de cada um
aws bedrock list-inference-profiles --region us-east-1 \
  --query "inferenceProfileSummaries[*].{id:inferenceProfileId, arn:inferenceProfileArn, status:status, regions:models[*].region}" --output json

# 4) Smoke test (5 chamadas: 4 embeddings + 1 Converse)
EMBEDDING_MODEL_ID=amazon.titan-embed-text-v2:0 \
CHAT_MODEL_ID=amazon.nova-micro-v1:0 \
AWS_REGION=us-east-1 \
python3 scripts/bedrock-smoke.py
```

- **Ativação de acesso:** os modelos Amazon (Titan/Nova) exigem **habilitar acesso** no console do Bedrock (`Bedrock → Model access → Manage model access` → marcar Titan Text Embeddings V2 e Nova Micro → `Save changes`). Em contas novas isso é self-service e imediato. Modelos de terceiros (Anthropic Claude) também exigem habilitar acesso e, em alguns casos, aceitar o EULA do provedor. **Passo exato a confirmar na conta:** se o `list-foundation-models` listar o modelo mas o `InvokeModel` devolver `AccessDeniedException`, o acesso ainda não foi habilitado — habilitar no console e aguardar alguns minutos.
- **Preços oficiais:** https://aws.amazon.com/bedrock/pricing/ (tabela por modelo) e https://docs.aws.amazon.com/bedrock/latest/userguide/model-parameters.html (IDs). Confirmar os valores da §3.

---

## 8. Smoke test — o que ele prova

`scripts/bedrock-smoke.py` (≤ 6 chamadas; usa 5) valida:

1. **Acesso real** ao Bedrock na região (se devolver `AccessDeniedException`, falta habilitar acesso ao modelo — §7).
2. **Qualidade do embedding em pt-BR**: cosseno de 4 frases — "café moído para coador" e "pó de café para passar" devem ficar claramente mais próximos entre si do que de "caneca de cerâmica" e "ração para cachorro".
3. **Uso de tokens** de uma chamada `Converse` (entrada/saída/total) — insumo direto para a estimativa de custo da §6.
