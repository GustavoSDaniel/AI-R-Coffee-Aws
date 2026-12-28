---
title: Sobre a loja
revisao: 2026-12-24
---

# Sobre a loja

## O que é a AI/R Coffee?

A AI/R Coffee é uma loja online de café e de tudo que gira em torno dele. O
catálogo reúne bebidas de café prontas, equipamentos e utensílios para preparar
café em casa, e itens de estilo de vida para quem gosta de café. A loja funciona
no modelo headless: a vitrine é um site estático e toda a operação (catálogo,
identidade, pagamento e pedidos) roda em serviços serverless na nuvem AWS.

## Quais categorias a loja tem?

O catálogo está organizado em três categorias: Café, Acessórios e Lifestyle.

- **Café**: bebidas à base de café, como cappuccino, flat white, cold brew,
  mocha, irish coffee e matcha latte.
- **Acessórios**: equipamentos e utensílios para preparo, como prensa francesa,
  moedor manual, chaleira, balança, filtros e Aeropress.
- **Lifestyle**: itens colecionáveis e de uso diário, como canecas, ecobags,
  adesivos, pins e pelúcias.

## Como funciona uma compra?

A compra acontece em poucas etapas. A pessoa escolhe os produtos e os adiciona
ao carrinho, entra na conta e finaliza pelo checkout. O pagamento é processado
pelo Stripe. Depois que o pagamento é confirmado, a loja confirma o pedido, dá
baixa no estoque dos itens e envia um e-mail de confirmação.

## Preciso ter conta para comprar?

Para finalizar uma compra é preciso estar conectado com uma conta. A conta é
gerenciada pelo Amazon Cognito e o login usa o fluxo padrão de autorização com
PKCE. Navegar pelo catálogo e ver os produtos não exige conta.

## O carrinho fica salvo?

O carrinho fica salvo localmente no navegador de quem navega. Ele não é
sincronizado entre dispositivos nem fica armazenado em um servidor.

## A loja tem loja física?

Não. A AI/R Coffee é uma loja exclusivamente online, sem ponto de venda físico.

## Como entro em contato?

O contato com a loja é feito pelos canais indicados no próprio site. Este
documento não reproduz e-mails, telefones ou outros dados de contato direto.
