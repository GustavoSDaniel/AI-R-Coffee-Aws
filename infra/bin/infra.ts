#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { FrontendStack } from '../lib/frontend-stack';
import { IdentityStack } from '../lib/identity-stack';
import { DatabaseStack } from '../lib/database-stack';
import { ApiStack } from '../lib/api-stack';
import { EventsStack } from '../lib/events-stack';
import { RagStack } from '../lib/rag-stack';

const app = new cdk.App();
const env = {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION,
};

const frontend = new FrontendStack(app, 'AirCoffee-Frontend', { env });

const identity = new IdentityStack(app, 'AirCoffee-Identity', {
    env,
    distribution: frontend.distribution,
});

const database = new DatabaseStack(app, 'AirCoffee-Database', { env });

// E-mail de alertas (orçamento + alarmes de DLQ). Vem de `-c alertEmail=...`
// ou da env ALERT_EMAIL — nunca fica hardcoded/commitado no repositório.
const alertEmail = process.env.ALERT_EMAIL ?? app.node.tryGetContext('alertEmail');
if (!alertEmail || alertEmail.trim() === '') {
    throw new Error(
        'alertEmail é obrigatório: passe `-c alertEmail=voce@exemplo.com` ou defina a variável ALERT_EMAIL.'
    );
}

const events = new EventsStack(app, 'AirCoffee-Events', {
    env,
    table: database.table,
    // Identidade SES verificada usada como remetente (sandbox: precisa ser um
    // endereço verificado). Ajustar via `--context sesFromEmail=...`.
    sesFromEmail: app.node.tryGetContext('sesFromEmail') ?? 'gutizica@gmail.com',
    alertEmail,
});

// Desafio 2, Parte B — RAG (Knowledge Base do Bedrock com S3 Vectors).
// Stack auto-contida (bucket de origem + vector bucket S3 Vectors + índice
// vetorial + KB + data source), na mesma região do restante do projeto.
// Atenção: o vector store usa o namespace `s3vectors` (vector bucket), NÃO um
// bucket S3 comum — ver `lib/rag-stack.ts` e `docs/desafio2/RAG.md`.
//
// Declarada ANTES do ApiStack: o assistente de chat (`/chat`) referencia a KB
// (id/arn) para a ferramenta `buscar_faq` (bedrock:Retrieve). A ordem aqui não
// determina a ordem de deploy (usamos deploy por stack), mas garante que o
// import/export cross-stack seja emitido corretamente.
const rag = new RagStack(app, 'AirCoffee-Rag', {
    env,
    embeddingModelId:
        app.node.tryGetContext('embeddingModelId') ?? 'amazon.titan-embed-text-v2:0',
    embeddingDimensions: app.node.tryGetContext('embeddingDimensions') ?? 1024,
});

new ApiStack(app, 'AirCoffee-Api', {
    env,
    siteBucket: frontend.bucket,
    distribution: frontend.distribution,
    userPool: identity.userPool,
    userPoolClient: identity.userPoolClient,
    cognitoDomain: identity.cognitoDomain,
    table: database.table,
    ordersTopic: events.topic,
    alertsTopic: events.alertsTopic,
    embeddingModelId:
        app.node.tryGetContext('embeddingModelId') ?? 'amazon.titan-embed-text-v2:0',
    embeddingDimensions: app.node.tryGetContext('embeddingDimensions') ?? 1024,
    chatModelId: app.node.tryGetContext('chatModelId') ?? 'amazon.nova-micro-v1:0',
    knowledgeBaseId: rag.knowledgeBaseId,
    knowledgeBaseArn: rag.knowledgeBaseArn,
    guardrailId: app.node.tryGetContext('guardrailId'),
    guardrailVersion: app.node.tryGetContext('guardrailVersion'),
});
