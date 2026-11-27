import * as cdk from 'aws-cdk-lib';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import { Construct } from 'constructs';

export interface IdentityStackProps extends cdk.StackProps {
    distribution: cloudfront.IDistribution;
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

        // A geração do js/config.js (que aponta para a URL da API) vive na ApiStack:
        // ela enxerga Cognito + API e quebra o ciclo Cognito <-> API.

        new cdk.CfnOutput(this, 'UserPoolId', { value: this.userPool.userPoolId });
        new cdk.CfnOutput(this, 'UserPoolClientId', { value: this.userPoolClient.userPoolClientId });
        new cdk.CfnOutput(this, 'CognitoDomainUrl', { value: `https://${this.cognitoDomain}` });
    }
}