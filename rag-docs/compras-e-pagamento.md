---
title: Compras e pagamento
revisao: 2026-12-24
---

# Compras e pagamento

## Como faço uma compra?

O processo é simples. Escolha os produtos, adicione-os ao carrinho, entre na sua
conta e vá para o checkout. No checkout, a loja valida os itens e o estoque e
cria uma sessão de pagamento. Você é redirecionado para o Stripe para pagar e,
ao concluir, volta para a loja.

## Preciso de conta para finalizar?

Sim. A finalização da compra exige uma conta conectada. A identidade é validada
por um token JWT emitido pelo Amazon Cognito. O catálogo e a busca são públicos,
mas o checkout e a consulta de pedidos exigem autenticação.

## Quais são as formas de pagamento?

O pagamento é processado pelo Stripe Checkout, na moeda real (BRL). A lista
exata de métodos aceitos depende da configuração da conta Stripe da loja.
[CONFIRMAR] a lista de métodos de pagamento (cartão, Pix, outros).

## Quando a cobrança acontece?

A cobrança acontece no Stripe no momento do pagamento. A loja cria o pedido com
status pendente e só o marca como pago depois que o Stripe confirma o pagamento.

## A loja valida o estoque antes de cobrar?

Sim. Antes de criar a sessão de pagamento, a loja confirma que cada produto
existe, está ativo e tem estoque suficiente. Se algum item não atender a essas
condições, a compra não é iniciada.

## Posso ser cobrado duas vezes por engano?

Não. O checkout usa chave de idempotência: repetir uma tentativa com a mesma
chave reutiliza a mesma sessão de pagamento e o mesmo pedido, sem criar uma
segunda cobrança.

## Como recebo a confirmação?

Depois que o pagamento é confirmado, a loja envia um e-mail de confirmação com o
número do pedido. O pedido também fica disponível para consulta na área de
pedidos da conta.

## Onde consulto meus pedidos?

Os pedidos da conta podem ser consultados na loja, na área logada. A consulta
exige autenticação.

## O que acontece se o pagamento falhar?

Se o pagamento não for concluído, o pedido permanece como pendente e não há
baixa de estoque. A compra pode ser tentada novamente.
