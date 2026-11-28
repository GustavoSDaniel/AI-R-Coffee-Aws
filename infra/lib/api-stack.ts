import * as cdk from 'aws-cdk-lib';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as s3deploy from 'aws-cdk-lib/aws-s3-deployment';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as apigwv2 from 'aws-cdk-lib/aws-apigatewayv2';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as ssm from 'aws-cdk-lib/aws-ssm';
import * as iam from 'aws-cdk-lib/aws-iam';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import { Platform } from 'aws-cdk-lib/aws-ecr-assets';
import * as cr from 'aws-cdk-lib/custom-resources';
import { Construct } from 'constructs';
import * as path from 'path';

export interface ApiStackProps extends cdk.StackProps {
    siteBucket: s3.IBucket;
    distribution: cloudfront.IDistribution;
    userPool: cognito.IUserPool;
    userPoolClient: cognito.IUserPoolClient;
    cognitoDomain: string;
    table: dynamodb.ITableV2;
    ordersTopic: sns.ITopic;
}

/**
 * Fase D — API e catálogo.
 *
 * Uma única Lambda (Spring Boot empacotada como container image via AWS Lambda
 * Web Adapter) atrás de um API Gateway HTTP, expondo o catálogo (produtos,
 * categorias, busca). A autorização continua no Spring Security (valida o JWT
 * do Cognito via issuer-uri), sem duplicar rotas no API Gateway.
 *
 * Também:
 *  - semeia o DynamoDB com a categoria "Bebidas Quentes" e 6 produtos (UUIDs
 *    fixos que casam com o fallback `frontend/products.json`);
 *  - gera `js/config.js` no deploy apontando para a URL desta API (a geração
 *    sai da IdentityStack para quebrar o ciclo Cognito <-> API).
 *
 * Referência: docs/MIGRATION_PLAN.md §4.1, §6.2 e §9 (Fase D).
 */
export class ApiStack extends cdk.Stack {
    constructor(scope: Construct, id: string, props: ApiStackProps) {
        super(scope, id, props);

        // Segredos do Stripe ficam no SSM Parameter Store (SecureString), nunca no código.
        // A API os lê em runtime via SDK (SecretsProvider): CloudFormation NÃO permite
        // referência dinâmica {{resolve:ssm-secure:...}} em variáveis de ambiente de Lambda.
        // Criar os parâmetros uma única vez, antes do deploy:
        //   aws ssm put-parameter --name /ai-r-coffee/stripe/secret-key --value sk_test_... --type SecureString
        //   aws ssm put-parameter --name /ai-r-coffee/stripe/webhook-secret --value whsec_... --type SecureString
        const STRIPE_SECRET_KEY_PARAM = '/ai-r-coffee/stripe/secret-key';
        const STRIPE_WEBHOOK_SECRET_PARAM = '/ai-r-coffee/stripe/webhook-secret';

        const fn = new lambda.DockerImageFunction(this, 'ApiFunction', {
            description: 'API Spring Boot da loja AI/R Coffee (catálogo + checkout + webhook)',
            code: lambda.DockerImageCode.fromImageAsset(
                path.join(__dirname, '../../ai-r-coffee-api'),
                { file: 'Dockerfile.lambda', platform: Platform.LINUX_AMD64 }
            ),
            // x86_64 para casar com a máquina de build (evita cross-compile no deploy).
            architecture: lambda.Architecture.X86_64,
            memorySize: 2048,
            timeout: cdk.Duration.seconds(29), // limite máximo do HTTP API
            environment: {
                PORT: '8080',
                SERVER_PORT: '8080',
                DYNAMODB_TABLE_NAME: props.table.tableName,
                COGNITO_ISSUER_URI: `https://cognito-idp.${this.region}.amazonaws.com/${props.userPool.userPoolId}`,
                API_CORS_ALLOWED_ORIGINS: `https://${props.distribution.distributionDomainName}`,
                FRONTEND_URL: `https://${props.distribution.distributionDomainName}`,
                ORDERS_TOPIC_ARN: props.ordersTopic.topicArn,
                STRIPE_SECRET_KEY_PARAM,
                STRIPE_WEBHOOK_SECRET_PARAM,
            },
        });

        // least-privilege: a API lê/escreve na tabela, publica no tópico de pedidos
        // e lê os segredos do SSM (GetParameter com decriptação).
        props.table.grantReadWriteData(fn);
        props.ordersTopic.grantPublish(fn);
        ssm.StringParameter.fromSecureStringParameterAttributes(this, 'StripeSecretKey', {
            parameterName: STRIPE_SECRET_KEY_PARAM,
        }).grantRead(fn);
        ssm.StringParameter.fromSecureStringParameterAttributes(this, 'StripeWebhookSecret', {
            parameterName: STRIPE_WEBHOOK_SECRET_PARAM,
        }).grantRead(fn);
        // SecureString usa a chave KMS gerenciada aws/ssm por padrão; o grantRead
        // acima cobre ssm:GetParameter, mas o kms:Decrypt precisa ser explícito.
        fn.addToRolePolicy(new iam.PolicyStatement({
            actions: ['kms:Decrypt'],
            resources: [`arn:aws:kms:${this.region}:${this.account}:alias/aws/ssm`],
        }));

        const integration = new HttpLambdaIntegration('ApiIntegration', fn);

        const httpApi = new apigwv2.HttpApi(this, 'HttpApi', {
            description: 'API pública da loja AI/R Coffee',
            corsPreflight: {
                allowOrigins: [
                    `https://${props.distribution.distributionDomainName}`,
                    'http://localhost:5500',
                    'http://127.0.0.1:5500',
                    'http://localhost:3000',
                    'http://127.0.0.1:3000',
                ],
                allowMethods: [apigwv2.CorsHttpMethod.ANY],
                allowHeaders: ['*'],
            },
        });

        httpApi.addRoutes({
            path: '/{proxy+}',
            methods: [apigwv2.HttpMethod.ANY],
            integration,
        });
        httpApi.addRoutes({
            path: '/',
            methods: [apigwv2.HttpMethod.ANY],
            integration,
        });

        this.seedData(props.table);
        this.generateRuntimeConfig(props, httpApi.apiEndpoint);

        new cdk.CfnOutput(this, 'ApiUrl', { value: httpApi.apiEndpoint });
        new cdk.CfnOutput(this, 'ApiBaseUrl', { value: `${httpApi.apiEndpoint}/api/v1` });
    }

    /**
     * Semeia a tabela com a categoria e os produtos da vitrine. UUIDs fixos para
     * casar com `frontend/products.json` (mesma categoria, mesmos produtos).
     */
    private seedData(table: dynamodb.ITableV2): void {
        const CATEGORY_ID = '28b747b8-c6fc-4e57-9754-4445dca70b68';
        const NOW = '2026-11-27T10:00:00Z';

        const S = (v: string) => ({ S: v });
        const N = (v: string) => ({ N: v });
        const BOOL = (v: boolean) => ({ BOOL: v });

        const categoryItem = {
            PK: S(`CAT#${CATEGORY_ID}`),
            SK: S('META'),
            itemType: S('CATEGORY'),
            id: S(CATEGORY_ID),
            name: S('Bebidas Quentes'),
            description: S('Cafés, chás e chocolate quente'),
            active: BOOL(true),
            createdAt: S(NOW),
            updatedAt: S(NOW),
        };

        const products = [
            { id: '6c358c03-04a4-40dc-be6d-fb54f18087d1', name: 'Cappuccino de Avelã', description: 'Equilíbrio perfeito entre café, leite vaporizado, muita espuma e um toque artesanal de xarope de avelã.', price: '16.50', quantity: 40, imageUrl: 'assets/img/img1.jpg' },
            { id: 'b15a3ab3-a506-4f8c-b304-48e94776cb8b', name: 'Flat White Australiano', description: 'Para quem ama café forte. Microespuma de leite aveludada sobre um ristretto duplo.', price: '15.90', quantity: 30, imageUrl: 'assets/img/img2.jpg' },
            { id: '8f9d45ed-1783-4798-8377-a381422c8cb2', name: 'Cold Brew Artesanal', description: 'Café extraído a frio por 18 horas. Refrescante, menos ácido e com notas intensas de chocolate amargo.', price: '18.00', quantity: 25, imageUrl: 'assets/img/img3.jpg' },
            { id: '7597546e-257b-47fa-8350-637fe9e08754', name: 'Mocha Chocolate Belga', description: 'A união dos deuses: espresso, leite cremoso e generosas raspas de autêntico chocolate belga.', price: '19.90', quantity: 35, imageUrl: 'assets/img/img4.jpg' },
            { id: 'c4c0bb0f-685d-4c83-b090-f6610bc2dd85', name: 'Latte Caramelo Salgado', description: 'O doce do caramelo encontra a complexidade do sal marinho num latte aveludado e reconfortante.', price: '17.50', quantity: 45, imageUrl: 'assets/img/img5.jpg' },
            { id: 'bd1ec914-5602-4409-88f4-d8f9a0ba8048', name: 'Affogato com Baunilha', description: 'A sobremesa perfeita. Uma bola de sorvete de baunilha artesanal afogada num shot quente de espresso.', price: '22.00', quantity: 15, imageUrl: 'assets/img/img6.jpg' },
        ];

        const productItems = products.map((p) => ({
            PK: S(`CAT#${CATEGORY_ID}`),
            SK: S(`PROD#${p.id}`),
            GSI1PK: S(`PROD#${p.id}`),
            GSI1SK: S(`CAT#${CATEGORY_ID}`),
            itemType: S('PRODUCT'),
            id: S(p.id),
            name: S(p.name),
            description: S(p.description),
            quantity: N(String(p.quantity)),
            unitMeasure: S('UN'),
            price: N(p.price),
            imageUrl: S(p.imageUrl),
            categoryId: S(CATEGORY_ID),
            active: BOOL(true),
            createdAt: S(NOW),
            updatedAt: S(NOW),
        }));

        const seed = new cr.AwsCustomResource(this, 'SeedData', {
            resourceType: 'Custom::SeedDynamoDb',
            installLatestAwsSdk: false,
            onCreate: {
                service: 'dynamodb',
                action: 'BatchWriteItem',
                parameters: {
                    RequestItems: {
                        [table.tableName]: [categoryItem, ...productItems].map((item) => ({
                            PutRequest: { Item: item },
                        })),
                    },
                },
                physicalResourceId: cr.PhysicalResourceId.of('ai-r-coffee-seed-v1'),
            },
            policy: cr.AwsCustomResourcePolicy.fromSdkCalls({
                resources: [table.tableArn],
            }),
        });

        // Garante que o seed só roda depois que a tabela existir.
        seed.node.addDependency(table);
    }

    /**
     * Gera o `js/config.js` no bucket do frontend, apontando o catálogo para esta API.
     */
    private generateRuntimeConfig(props: ApiStackProps, apiEndpoint: string): void {
        const configScript = `
const isLocal = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';

window.CONFIG = {
  API_BASE_URL: isLocal
    ? 'http://localhost:7070/api/v1'
    : '${apiEndpoint}/api/v1',

  cognito: {
    region: '${this.region}',
    userPoolId: '${props.userPool.userPoolId}',
    clientId: '${props.userPoolClient.userPoolClientId}',
    domain: '${props.cognitoDomain}'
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
    }
}
