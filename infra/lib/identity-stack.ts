import * as cdk from 'aws-cdk-lib';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as logs from 'aws-cdk-lib/aws-logs';
import { Construct } from 'constructs';
import * as fs from 'fs';
import * as path from 'path';

/**
 * Logo do login (managed login), carregado na síntese e enviado como asset
 * `FORM_LOGO`, que aparece no topo do cartão — como era no Keycloak.
 */
const LOGO_BASE64 = fs
    .readFileSync(path.join(__dirname, '../assets/cognito-logo.png'))
    .toString('base64');

/**
 * Fundo do login: creme da loja (#f7f1e7 → #f4ebdc) com brilhos suaves em
 * dourado e terracota, espelhando o `body` do site (a managed login usa uma
 * imagem de fundo padrão da AWS se não receber uma própria).
 */
const BACKGROUND_BASE64 = fs
    .readFileSync(path.join(__dirname, '../assets/cognito-bg.svg'))
    .toString('base64');

/**
 * Estilo do "managed login" do Cognito, aproximando o visual do Keycloak:
 * cartão centralizado, cores da marca AI/R Coffee, campos e botão arredondados.
 *
 * As cores usam o formato RGBA de 8 dígitos hexadecimais (RRGGBBAA) esperado
 * pelo campo `settings`. O idioma (pt-BR) NÃO é configurado aqui: ele entra via
 * query `lang=pt-BR` na URL de autorização (ver js/auth.js).
 */
const MANAGED_LOGIN_SETTINGS = {
    categories: {
        form: {
            location: { horizontal: 'CENTER', vertical: 'CENTER' },
            sessionTimerDisplay: 'NONE',
        },
        global: {
            colorSchemeMode: 'LIGHT',
            pageHeader: { enabled: false },
            pageFooter: { enabled: false },
            spacingDensity: 'REGULAR',
        },
    },
    components: {
        pageBackground: {
            image: { enabled: true },
            lightMode: { color: 'f7f1e7ff' },
        },
        form: {
            borderRadius: 16,
            lightMode: {
                backgroundColor: 'fffdf8ff',
                borderColor: 'e6dac6ff',
            },
            logo: {
                enabled: true,
                formInclusion: 'IN',
                location: 'CENTER',
                position: 'TOP',
            },
        },
        primaryButton: {
            lightMode: {
                defaults: { backgroundColor: 'bf6843ff', textColor: 'ffffffff' },
                hover: { backgroundColor: 'a04f2eff', textColor: 'ffffffff' },
                active: { backgroundColor: 'a04f2eff', textColor: 'ffffffff' },
            },
        },
        pageText: {
            lightMode: {
                bodyColor: '4a3226ff',
                descriptionColor: '6d5a49ff',
                headingColor: '2a1a12ff',
            },
        },
    },
    componentClasses: {
        input: {
            borderRadius: 10,
            lightMode: {
                defaults: { backgroundColor: 'fffdf8ff', borderColor: 'd6c6acff' },
                placeholderColor: '8d7b6aff',
            },
        },
        inputLabel: {
            lightMode: { textColor: '4a3226ff' },
        },
        link: {
            lightMode: {
                defaults: { textColor: 'bf6843ff' },
                hover: { textColor: 'a04f2eff' },
            },
        },
    },
};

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
            // Managed login (login/cadastro em pt-BR) exige ESSENTIALS ou PLUS.
            featurePlan: cognito.FeaturePlan.ESSENTIALS,
            removalPolicy: cdk.RemovalPolicy.DESTROY,
        });

        // Cadastro sem fricção: o PreSignUp força a auto-confirmação e marca o
        // e-mail como verificado, evitando a etapa de "verificar código por e-mail".
        // Sem esse gatilho, o managed login deixa a conta UNCONFIRMED mesmo com
        // autoVerify configurado (o status só avança se o usuário confirmar).
        this.userPool.addTrigger(
            cognito.UserPoolOperation.PRE_SIGN_UP,
            new lambda.Function(this, 'PreSignUpTrigger', {
                runtime: lambda.Runtime.NODEJS_22_X,
                handler: 'index.handler',
                code: lambda.Code.fromInline(`
exports.handler = async (event) => {
  event.response.autoConfirmUser = true;
  event.response.autoVerifyEmail = true;
  return event;
};
`),
                // LogGroup explícito com retenção de 14 dias (sem `logRetention`).
                logGroup: new logs.LogGroup(this, 'PreSignUpLogGroup', {
                    logGroupName: '/aws/lambda/ai-r-coffee-presignup',
                    retention: logs.RetentionDays.TWO_WEEKS,
                    removalPolicy: cdk.RemovalPolicy.DESTROY,
                }),
            })
        );

        const domain = this.userPool.addDomain('CognitoDomain', {
            cognitoDomain: {
                domainPrefix: `ai-r-coffee-${cdk.Aws.ACCOUNT_ID}`,
            },
            // Managed login é o único modo que suporta localização (lang=pt-BR).
            managedLoginVersion: cognito.ManagedLoginVersion.NEWER_MANAGED_LOGIN,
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

        // Branding do managed login: logo no topo do cartão + cores da marca +
        // formulário centralizado. (O CSS da classic hosted UI não se aplica ao
        // managed login, então foi removido.)
        new cognito.CfnManagedLoginBranding(this, 'ManagedLoginBranding', {
            userPoolId: this.userPool.userPoolId,
            clientId: this.userPoolClient.userPoolClientId,
            assets: [
                {
                    category: 'FORM_LOGO',
                    colorMode: 'LIGHT',
                    extension: 'PNG',
                    bytes: LOGO_BASE64,
                },
                {
                    category: 'PAGE_BACKGROUND',
                    colorMode: 'LIGHT',
                    extension: 'SVG',
                    bytes: BACKGROUND_BASE64,
                },
            ],
            settings: MANAGED_LOGIN_SETTINGS,
        });

        // A geração do js/config.js (que aponta para a URL da API) vive na ApiStack:
        // ela enxerga Cognito + API e quebra o ciclo Cognito <-> API.

        new cdk.CfnOutput(this, 'UserPoolId', { value: this.userPool.userPoolId });
        new cdk.CfnOutput(this, 'UserPoolClientId', { value: this.userPoolClient.userPoolClientId });
        new cdk.CfnOutput(this, 'CognitoDomainUrl', { value: `https://${this.cognitoDomain}` });
    }
}