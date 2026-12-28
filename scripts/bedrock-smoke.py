#!/usr/bin/env python3
"""
Smoke test do Amazon Bedrock — prova de acesso + evidência de custo.

Total de chamadas: 5 (limite pedido: no máximo 6).
  (a) 4 x InvokeModel (embeddings) + similaridade de cosseno;
  (b) 1 x Converse (chat) + uso de tokens.

Modelos vêm de variáveis de ambiente (espelham as chaves de contexto do CDK):
  EMBEDDING_MODEL_ID     (default: amazon.titan-embed-text-v2:0)
  EMBEDDING_DIMENSIONS   (default: 256  — Titan V2 aceita 256/512/1024)
  CHAT_MODEL_ID          (default: amazon.nova-micro-v1:0)
  AWS_REGION             (default: us-east-1)

Para perfis de inferência (cross-region), passe o ARN do perfil em CHAT_MODEL_ID.
Dependência: boto3 (pip install boto3).
"""
import json
import math
import os

import boto3

REGION = os.environ.get("AWS_REGION", "us-east-1")
EMBEDDING_MODEL_ID = os.environ.get("EMBEDDING_MODEL_ID", "amazon.titan-embed-text-v2:0")
EMBEDDING_DIMENSIONS = int(os.environ.get("EMBEDDING_DIMENSIONS", "256"))
CHAT_MODEL_ID = os.environ.get("CHAT_MODEL_ID", "amazon.nova-micro-v1:0")

PHRASES = [
    "café moído para coador",
    "pó de café para passar",
    "caneca de cerâmica",
    "ração para cachorro",
]

client = boto3.client("bedrock-runtime", region_name=REGION)


def embed(text: str) -> list[float]:
    body = {"inputText": text, "dimensions": EMBEDDING_DIMENSIONS}
    resp = client.invoke_model(
        modelId=EMBEDDING_MODEL_ID,
        contentType="application/json",
        accept="application/json",
        body=json.dumps(body),
    )
    payload = json.loads(resp["body"].read().decode("utf-8"))
    return payload["embedding"]


def cosine(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    return dot / (na * nb) if na and nb else 0.0


def main() -> None:
    print(f"region              : {REGION}")
    print(f"embedding model     : {EMBEDDING_MODEL_ID} (dim={EMBEDDING_DIMENSIONS})")
    print(f"chat model          : {CHAT_MODEL_ID}")
    print()

    # (a) embeddings + cosseno — 4 chamadas
    vectors = [embed(p) for p in PHRASES]

    print("Cosseno entre as 4 frases (índice = frase):")
    header = "       " + "".join(f"  [{i}]" for i in range(len(PHRASES)))
    print(header)
    for i in range(len(PHRASES)):
        row = "  ".join(f"{cosine(vectors[i], vectors[j]):.3f}" for j in range(len(PHRASES)))
        print(f"[{i}] {PHRASES[i]:<24} -> {row}")

    print()
    print("Checagem (0 e 1 devem ser bem mais próximos entre si do que dos demais):")
    sim_0_1 = cosine(vectors[0], vectors[1])
    sim_0_2 = cosine(vectors[0], vectors[2])
    sim_0_3 = cosine(vectors[0], vectors[3])
    print(f"  cosseno(0,1) 'café moído' x 'pó de café'  = {sim_0_1:.3f}")
    print(f"  cosseno(0,2) 'café moído' x 'caneca'      = {sim_0_2:.3f}")
    print(f"  cosseno(0,3) 'café moído' x 'ração'       = {sim_0_3:.3f}")
    ok = sim_0_1 > sim_0_2 and sim_0_1 > sim_0_3
    print(f"  OK: {ok}")
    print()

    # (b) Converse — 1 chamada
    resp = client.converse(
        modelId=CHAT_MODEL_ID,
        messages=[
            {"role": "user", "content": [{"text": "Responda em uma frase: qual a diferença entre café coado e espresso?"}]}
        ],
        inferenceConfig={"maxTokens": 128, "temperature": 0.7},
    )

    usage = resp["usage"]
    text = resp["output"]["message"]["content"][0]["text"]
    print("Converse — resposta:")
    print(f"  {text.strip()}")
    print()
    print("Uso de tokens (1 chamada):")
    print(f"  inputTokens  = {usage['inputTokens']}")
    print(f"  outputTokens = {usage['outputTokens']}")
    print(f"  totalTokens  = {usage['totalTokens']}")


if __name__ == "__main__":
    main()
