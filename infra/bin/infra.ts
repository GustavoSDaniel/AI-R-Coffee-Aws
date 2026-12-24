#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { FrontendStack } from '../lib/frontend-stack';
import { IdentityStack } from '../lib/identity-stack';
import { DatabaseStack } from '../lib/database-stack';
import { ApiStack } from '../lib/api-stack';
import { EventsStack } from '../lib/events-stack';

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

new ApiStack(app, 'AirCoffee-Api', {
    env,
    siteBucket: frontend.bucket,
    distribution: frontend.distribution,
    userPool: identity.userPool,
    userPoolClient: identity.userPoolClient,
    cognitoDomain: identity.cognitoDomain,
    table: database.table,
    ordersTopic: events.topic,
});
