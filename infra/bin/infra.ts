#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { FrontendStack } from '../lib/frontend-stack';
import { IdentityStack } from '../lib/identity-stack';
import { DatabaseStack } from '../lib/database-stack';
import { ApiStack } from '../lib/api-stack';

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

new ApiStack(app, 'AirCoffee-Api', {
    env,
    siteBucket: frontend.bucket,
    distribution: frontend.distribution,
    userPool: identity.userPool,
    userPoolClient: identity.userPoolClient,
    cognitoDomain: identity.cognitoDomain,
    table: database.table,
});
