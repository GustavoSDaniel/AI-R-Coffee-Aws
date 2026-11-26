#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { FrontendStack } from '../lib/frontend-stack';
import { IdentityStack } from '../lib/identity-stack';
import { DatabaseStack } from '../lib/database-stack';

const app = new cdk.App();
const env = {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION,
};

const frontend = new FrontendStack(app, 'AirCoffee-Frontend', { env });

new IdentityStack(app, 'AirCoffee-Identity', {
    env,
    siteBucket: frontend.bucket,
    distribution: frontend.distribution,
});

new DatabaseStack(app, 'AirCoffee-Database', { env });