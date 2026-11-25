import * as cdk from 'aws-cdk-lib';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as s3deploy from 'aws-cdk-lib/aws-s3-deployment';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import { Construct } from 'constructs';

export interface IdentityStackProps extends cdk.StackProps {
    siteBucket: s3.IBucket;
    distribution: cloudfront.IDistribution;
    apiBaseUrl?: string;
}

export class IdentityStack extends cdk.Stack {
    public readonly userPool: cognito.UserPool;
    public readonly userPoolClient: cognito.UserPoolClient;
    public readonly cognitoDomain: string;

    constructor(scope: Construct, id: string, props: IdentityStackProps) {
        super(scope, id, props);

        const cloudfrontUrl = `https://${props.distribution.distributionDomainName}`;
        const callbackUrls = [
            `${cloudfrontUrl}/`,
            'http://localhost:5500/',
            'http://127.0.0.1:5500/',
            'http://localhost:3000/',
            'http://127.0.0.1:3000/',
        ];

        this.userPool = new cognito.UserPool(this, 'UserPool', {
            userPoolName: 'ai-r-coffee-users',
            selfSignUpEnabled: true,
            signInAliases: { email: true },
            autoVerify: { email: true },
            standardAttributes: {
                email: { required: true, mutable: true },
                fullname: { required: false, mutable: true },
            },
            passwordPolicy: {
                minLength: 8,
                requireLowercase: true,
                requireUppercase: true,
                requireDigits: true,
                requireSymbols: false,
            },
            accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
            removalPolicy: cdk.RemovalPolicy.DESTROY,
        });

        const domain = this.userPool.addDomain('CognitoDomain', {
            cognitoDomain: {
                domainPrefix: `ai-r-coffee-${cdk.Aws.ACCOUNT_ID}`,
            },
        });

        this.cognitoDomain = `${domain.domainName}.auth.${this.region}.amazoncognito.com`;

        this.userPoolClient = this.userPool.addClient('SpaClient', {
            userPoolClientName: 'ai-r-coffee-spa',
            generateSecret: false, // Obrigatório para PKCE no navegador
            authFlows: {
                userSrp: true,
            },
            oAuth: {
                flows: { authorizationCodeGrant: true },
                scopes: [
                    cognito.OAuthScope.OPENID,
                    cognito.OAuthScope.PROFILE,
                    cognito.OAuthScope.EMAIL,
                ],
                callbackUrls,
                logoutUrls: callbackUrls,
            },
        });

        new cognito.CfnUserPoolGroup(this, 'AdminGroup', {
            userPoolId: this.userPool.userPoolId,
            groupName: 'ADMIN',
            description: 'Administradores da loja AI/R Coffee',
        });

        new cognito.CfnUserPoolGroup(this, 'ConsumerGroup', {
            userPoolId: this.userPool.userPoolId,
            groupName: 'CONSUMER',
            description: 'Clientes da loja AI/R Coffee',
        });

        // Gera js/config.js no deploy quebrando a dependência circular
        const configScript = `
const isLocal = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';

window.CONFIG = {
  API_BASE_URL: isLocal
    ? 'http://localhost:7070/api/v1'
    : '${props.apiBaseUrl ?? 'https://api.ai-r-coffee.gustavosdaniel.com/api/v1'}',

  cognito: {
    region: '${this.region}',
    userPoolId: '${this.userPool.userPoolId}',
    clientId: '${this.userPoolClient.userPoolClientId}',
    domain: '${this.cognitoDomain}'
  },

  currency: 'BRL',
  locale: 'pt-BR',
  pageSize: 12,
  cartStorageKey: 'aircoffee.cart.v1'
};
`.trim();

        new s3deploy.BucketDeployment(this, 'DeployRuntimeConfig', {
            sources: [s3deploy.Source.data('js/config.js', configScript)],
            destinationBucket: props.siteBucket,
            distribution: props.distribution,
            distributionPaths: ['/js/config.js'],
        });

        new cdk.CfnOutput(this, 'UserPoolId', { value: this.userPool.userPoolId });
        new cdk.CfnOutput(this, 'UserPoolClientId', { value: this.userPoolClient.userPoolClientId });
        new cdk.CfnOutput(this, 'CognitoDomainUrl', { value: `https://${this.cognitoDomain}` });
    }
}