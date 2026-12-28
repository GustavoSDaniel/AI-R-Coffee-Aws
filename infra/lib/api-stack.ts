import * as cdk from 'aws-cdk-lib';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as s3deploy from 'aws-cdk-lib/aws-s3-deployment';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as lambdaNodejs from 'aws-cdk-lib/aws-lambda-nodejs';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as apigwv2 from 'aws-cdk-lib/aws-apigatewayv2';
import { AccessLogFormat } from 'aws-cdk-lib/aws-apigateway';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as ssm from 'aws-cdk-lib/aws-ssm';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as cw_actions from 'aws-cdk-lib/aws-cloudwatch-actions';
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
    /** Tópico de alertas (do EventsStack) para o alarme de erros da busca. */
    alertsTopic: sns.ITopic;
    /** Modelo de embeddings (BEDROCK.md §2 / decisão D5). Vem do contexto CDK. */
    embeddingModelId?: string;
    /** Dimensão do vetor (Titan V2: 256/512/1024). Default 1024 — ver config.ts. */
    embeddingDimensions?: number;
    /** Modelo de chat do assistente (BEDROCK.md §2 / decisão D5). Default Nova Micro. */
    chatModelId?: string;
    /** ID da Knowledge Base (do RagStack) para a ferramenta `buscar_faq`. */
    knowledgeBaseId?: string;
    /** ARN da Knowledge Base (do RagStack) para a IAM `bedrock:Retrieve`. */
    knowledgeBaseArn?: string;
    /** Guardrail opcional (decisão D6) — aplicado só se id+version forem informados. */
    guardrailId?: string;
    guardrailVersion?: string;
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

        // LogGroup explícito com retenção de 14 dias (sem o legado `logRetention`,
        // que cria um CustomResource para atualizar o grupo retroativamente). O
        // nome é determinístico e NÃO casa com o nome físico da Lambda
        // (auto-gerado), evitando o erro "already exists" quando a Lambda já
        // criou `/aws/lambda/<nome>` por conta própria.
        const fnLogGroup = new logs.LogGroup(this, 'ApiLogGroup', {
            logGroupName: '/aws/lambda/ai-r-coffee-api',
            retention: logs.RetentionDays.TWO_WEEKS,
            removalPolicy: cdk.RemovalPolicy.DESTROY,
        });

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
            logGroup: fnLogGroup,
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

        // ── Busca semântica (Desafio 2) ─────────────────────────────────────
        // Lambda TypeScript (decisão D3) que serve `GET /api/v1/search`. Carrega
        // o índice do bucket privado e combina cosseno (Bedrock Titan V2) com
        // palavras-chave via RRF (decisão D4: S3 + cosseno em memória, sem
        // OpenSearch).
        const embeddingModelId =
            props.embeddingModelId ?? 'amazon.titan-embed-text-v2:0';
        const embeddingDimensions = props.embeddingDimensions ?? 1024;

        const searchIndexBucket = new s3.Bucket(this, 'SearchIndexBucket', {
            // Bucket privado: só a Lambda de busca (e o CLI de embed) leem.
            blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
            encryption: s3.BucketEncryption.S3_MANAGED,
            enforceSSL: true,
            removalPolicy: cdk.RemovalPolicy.DESTROY,
            autoDeleteObjects: true,
        });

        const searchFn = new lambdaNodejs.NodejsFunction(this, 'SearchFunction', {
            description: 'Busca semântica híbrida (Bedrock Titan embeddings + palavras-chave)',
            entry: path.join(__dirname, '../../search/src/lambda.ts'),
            // O código-fonte vive na raiz do repositório (fora do pacote `infra`),
            // onde também estão as dependências @aws-sdk do bundle.
            projectRoot: path.join(__dirname, '../..'),
            handler: 'handler',
            runtime: lambda.Runtime.NODEJS_22_X,
            architecture: lambda.Architecture.ARM_64,
            memorySize: 512,
            timeout: cdk.Duration.seconds(10),
            logGroup: new logs.LogGroup(this, 'SearchLogGroup', {
                logGroupName: '/aws/lambda/ai-r-coffee-search',
                retention: logs.RetentionDays.TWO_WEEKS,
                removalPolicy: cdk.RemovalPolicy.DESTROY,
            }),
            environment: {
                SEARCH_INDEX_BUCKET: searchIndexBucket.bucketName,
                SEARCH_INDEX_KEY: 'embeddings.v1.json',
                EMBEDDING_MODEL_ID: embeddingModelId,
                EMBEDDING_DIMENSIONS: String(embeddingDimensions),
                MIN_RELEVANCE_COSINE: '0.16',
                SEMANTIC_RANK_THRESHOLD: '0.25',
                EMBED_TIMEOUT_MS: '2000',
                SEARCH_CACHE_SIZE: '100',
                RRF_K: '60',
            },
        });

        // least-privilege: leitura do índice + InvokeModel só no modelo configurado.
        searchIndexBucket.grantRead(searchFn);
        searchFn.addToRolePolicy(new iam.PolicyStatement({
            actions: ['bedrock:InvokeModel'],
            resources: [
                `arn:aws:bedrock:${this.region}::foundation-model/${embeddingModelId}`,
            ],
        }));

        // Alarme de erros da busca (≥1 erro/min → tópico de alertas).
        new cloudwatch.Alarm(this, 'SearchErrorAlarm', {
            alarmName: 'ai-r-coffee-search-errors',
            metric: searchFn.metricErrors({
                period: cdk.Duration.minutes(1),
                statistic: 'Sum',
            }),
            threshold: 1,
            evaluationPeriods: 1,
            comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
            treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
        }).addAlarmAction(new cw_actions.SnsAction(props.alertsTopic));

        new cdk.CfnOutput(this, 'SearchIndexBucketName', {
            value: searchIndexBucket.bucketName,
        });

        // ── Assistente de chat (Desafio 2) ─────────────────────────────────
        // Lambda TypeScript que serve `POST /api/v1/chat`. Usa o Bedrock
        // `Converse` com tool use: `buscar_faq` (Retrieve na KB) e
        // `buscar_produtos` (reaproveita o SearchEngine do P4, sem duplicar).
        // O prompt do sistema vem de `prompts/agente-sistema.md`, embutido no
        // bundle via loader de texto (`.md` → `text`).
        const chatModelId = props.chatModelId ?? 'amazon.nova-micro-v1:0';
        const guardrailConfigured = Boolean(props.guardrailId && props.guardrailVersion);

        const chatFn = new lambdaNodejs.NodejsFunction(this, 'ChatFunction', {
            description: 'Assistente de chat da loja (Bedrock Converse + tool use)',
            entry: path.join(__dirname, '../../chat/src/lambda.ts'),
            projectRoot: path.join(__dirname, '../..'),
            handler: 'handler',
            runtime: lambda.Runtime.NODEJS_22_X,
            architecture: lambda.Architecture.ARM_64,
            memorySize: 512,
            timeout: cdk.Duration.seconds(28), // abaixo do teto de 29 s do HTTP API
            bundling: {
                loader: { '.md': 'text' },
            },
            logGroup: new logs.LogGroup(this, 'ChatLogGroup', {
                logGroupName: '/aws/lambda/ai-r-coffee-chat',
                retention: logs.RetentionDays.TWO_WEEKS,
                removalPolicy: cdk.RemovalPolicy.DESTROY,
            }),
            environment: {
                CHAT_MODEL_ID: chatModelId,
                RAG_KB_ID: props.knowledgeBaseId ?? '',
                SEARCH_INDEX_BUCKET: searchIndexBucket.bucketName,
                SEARCH_INDEX_KEY: 'embeddings.v1.json',
                EMBEDDING_MODEL_ID: embeddingModelId,
                EMBEDDING_DIMENSIONS: String(embeddingDimensions),
                MIN_RELEVANCE_COSINE: '0.16',
                SEMANTIC_RANK_THRESHOLD: '0.25',
                EMBED_TIMEOUT_MS: '2000',
                RRF_K: '60',
                FAQ_MIN_SCORE: '0.5',
                CHAT_ENABLED: 'true',
                GUARDRAIL_ID: props.guardrailId ?? '',
                GUARDRAIL_VERSION: props.guardrailVersion ?? '',
            },
        });

        // least-privilege: índice de busca + InvokeModel (chat + embeddings) +
        // Retrieve na KB. Guardrail (ApplyGuardrail) só se configurado.
        searchIndexBucket.grantRead(chatFn);
        chatFn.addToRolePolicy(new iam.PolicyStatement({
            actions: ['bedrock:InvokeModel'],
            resources: [
                `arn:aws:bedrock:${this.region}::foundation-model/${chatModelId}`,
                `arn:aws:bedrock:${this.region}::foundation-model/${embeddingModelId}`,
            ],
        }));
        if (props.knowledgeBaseArn) {
            chatFn.addToRolePolicy(new iam.PolicyStatement({
                actions: ['bedrock:Retrieve'],
                resources: [props.knowledgeBaseArn],
            }));
        }
        if (guardrailConfigured) {
            chatFn.addToRolePolicy(new iam.PolicyStatement({
                actions: ['bedrock:ApplyGuardrail'],
                resources: [
                    `arn:aws:bedrock:${this.region}:${this.account}:guardrail/${props.guardrailId}`,
                ],
            }));
        }

        // Alarme de erros do chat (≥1 erro/min → tópico de alertas).
        new cloudwatch.Alarm(this, 'ChatErrorAlarm', {
            alarmName: 'ai-r-coffee-chat-errors',
            metric: chatFn.metricErrors({
                period: cdk.Duration.minutes(1),
                statistic: 'Sum',
            }),
            threshold: 1,
            evaluationPeriods: 1,
            comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
            treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
        }).addAlarmAction(new cw_actions.SnsAction(props.alertsTopic));

        const integration = new HttpLambdaIntegration('ApiIntegration', fn);

        // Log de acesso do API Gateway: log group explícito, retenção 14 dias.
        const accessLogGroup = new logs.LogGroup(this, 'ApiAccessLogGroup', {
            logGroupName: '/aws/apigateway/ai-r-coffee-api',
            retention: logs.RetentionDays.TWO_WEEKS,
            removalPolicy: cdk.RemovalPolicy.DESTROY,
        });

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
            // Sem stage implícito: criamos um $default explícito com throttle e
            // access log abaixo.
            createDefaultStage: false,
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

        // Rotas explícitas para os endpoints sensíveis, para permitir throttle
        // por rota (RouteSettings). Elas vencem o catch-all /{proxy+} e entregam
        // o MESMO caminho completo ao Spring (a integração é a mesma).
        const checkoutRoutes = httpApi.addRoutes({
            path: '/api/v1/checkout/session',
            methods: [apigwv2.HttpMethod.POST],
            integration,
        });
        const orderRoutes = httpApi.addRoutes({
            path: '/api/v1/orders/{orderId}',
            methods: [apigwv2.HttpMethod.GET],
            integration,
        });
        const searchRoutes = httpApi.addRoutes({
            path: '/api/v1/search',
            methods: [apigwv2.HttpMethod.GET],
            integration: new HttpLambdaIntegration('SearchIntegration', searchFn),
        });
        const chatRoutes = httpApi.addRoutes({
            path: '/api/v1/chat',
            methods: [apigwv2.HttpMethod.POST],
            integration: new HttpLambdaIntegration('ChatIntegration', chatFn),
        });

        // Stage $default com throttle padrão (20 req/s, burst 40) + access log.
        // O webhook /webhook/stripe NÃO tem RouteSettings específico: herda o
        // padrão do stage (não é limitado de forma agressiva).
        const defaultStage = httpApi.addStage('DefaultStage', {
            stageName: '$default',
            autoDeploy: true,
            throttle: {
                rateLimit: 20,
                burstLimit: 40,
            },
            accessLogSettings: {
                destination: new apigwv2.LogGroupLogDestination(accessLogGroup),
                format: AccessLogFormat.jsonWithStandardFields(),
            },
        });

        // Throttle mais restritivo em checkout/orders (operações que criam sessão
        // Stripe / consultam pedidos): menos tolerante que o padrão do stage.
        // Sem reserved concurrency (o throttle de API é suficiente e não limita a
        // concorrência da Lambda).
        // `routeSettings` é `any` no L1 (CfnStage): usa os nomes CloudFormation
        // (PascalCase) diretamente, sem a renomeação que o CDK faz em props tipadas.
        const cfnStage = defaultStage.node.defaultChild as apigwv2.CfnStage;
        cfnStage.routeSettings = {
            'POST /api/v1/checkout/session': {
                ThrottlingBurstLimit: 10,
                ThrottlingRateLimit: 5,
            },
            'GET /api/v1/orders/{orderId}': {
                ThrottlingBurstLimit: 10,
                ThrottlingRateLimit: 5,
            },
            'GET /api/v1/search': {
                ThrottlingBurstLimit: 10,
                ThrottlingRateLimit: 5,
            },
            // Assistente de chat: mais restrito (2 req/s, burst 5) — cada
            // chamada custa inferência no Bedrock (Converse + tool use).
            'POST /api/v1/chat': {
                ThrottlingBurstLimit: 5,
                ThrottlingRateLimit: 2,
            },
        };
        // Dependência explícita: o Stage (com RouteSettings) precisa esperar as
        // rotas serem criadas. Sem isso, o CloudFormation tenta aplicar as
        // settings antes de a rota existir (rotas novas neste update) e falha
        // com "Unable to find Route by key ...".
        for (const route of [...checkoutRoutes, ...orderRoutes, ...searchRoutes, ...chatRoutes]) {
            cfnStage.addDependency(route.node.defaultChild as cdk.CfnResource);
        }

        this.seedData(props.table);
        this.generateRuntimeConfig(props, httpApi.apiEndpoint);

        new cdk.CfnOutput(this, 'ApiUrl', { value: httpApi.apiEndpoint });
        new cdk.CfnOutput(this, 'ApiBaseUrl', { value: `${httpApi.apiEndpoint}/api/v1` });
    }

    /**
     * Semeia a tabela com o catálogo da vitrine (3 categorias + 25 produtos).
     * UUIDs fixos para casar com `frontend/products.json` (fallback) e com as
     * imagens `assets/img/img*.jpg` servidas pelo frontend.
     *
     * O `onUpdate` repete a escrita em todo re-deploy: `PutRequest` é idempotente
     * (sobrescreve a mesma PK/SK), e os `DeleteRequest` dos itens do seed antigo
     * são no-ops depois da primeira migração — mantém a tabela convergente.
     */
    private seedData(table: dynamodb.ITableV2): void {
        const NOW = '2026-11-28T00:00:00Z';

        const S = (v: string) => ({ S: v });
        const N = (v: string) => ({ N: v });
        const BOOL = (v: boolean) => ({ BOOL: v });

        // ── Categorias ─────────────────────────────────────────────────────
        const CAFE = '0cc5fb9e-93a6-4251-ac87-0ba755d729d2';
        const ACESSORIOS = '6356afbf-81b4-4322-8f04-d2fa86a44176';
        const LIFESTYLE = 'a53f6849-37eb-4450-a7ca-dd00a22b68f9';

        const categories = [
            { id: CAFE, name: 'Café', description: 'Grãos e pó selecionados de torrefações especiais, para todos os métodos de preparo.' },
            { id: ACESSORIOS, name: 'Acessórios', description: 'Equipamentos e utensílios para preparar o café perfeito em casa.' },
            { id: LIFESTYLE, name: 'Lifestyle', description: 'Leve a paixão pelo café para o seu dia a dia com itens exclusivos e colecionáveis da AI/R Coffee.' },
        ];

        // ── Produtos ───────────────────────────────────────────────────────
        const products = [
            // Café
            { id: '6493ebb8-e5e2-46c1-b05b-103f6b54d2e2', categoryId: CAFE, name: 'Cappuccino de Avelã', description: 'Equilíbrio perfeito entre café, leite vaporizado, muita espuma e um toque artesanal de xarope de avelã.', price: '16.50', quantity: 999999, unitMeasure: 'UN', imageUrl: 'assets/img/img1.jpg' },
            { id: '0bb5704d-c153-4f07-bc27-38a542ec781b', categoryId: CAFE, name: 'Flat White Australiano', description: 'Para quem ama café forte. Microespuma de leite aveludada sobre um ristretto duplo.', price: '15.90', quantity: 999999, unitMeasure: 'UN', imageUrl: 'assets/img/img2.jpg' },
            { id: '44153c1a-cf09-42b1-be8c-dca5ba0b7c79', categoryId: CAFE, name: 'Cold Brew Artesanal', description: 'Café extraído a frio por 18 horas. Refrescante, menos ácido e com notas intensas de chocolate amargo.', price: '18.00', quantity: 999999, unitMeasure: 'UN', imageUrl: 'assets/img/img3.jpg' },
            { id: '49df0504-c16d-47cb-a8f6-b9852295e041', categoryId: CAFE, name: 'Mocha Chocolate Belga', description: 'A união dos deuses: espresso, leite cremoso e generosas raspas de autêntico chocolate belga.', price: '19.90', quantity: 999999, unitMeasure: 'UN', imageUrl: 'assets/img/img4.jpg' },
            { id: '28682d05-831b-4079-94dd-57457e63a26c', categoryId: CAFE, name: 'Irish Coffee Clássico', description: 'Bebida quente revigorante combinando café, whiskey irlandês e uma coroa de creme de leite batido.', price: '28.90', quantity: 999999, unitMeasure: 'UN', imageUrl: 'assets/img/img7.jpg' },
            { id: '52000fbf-f64d-4b57-b822-00be7f991dca', categoryId: CAFE, name: 'Matcha Latte', description: 'Alternativa zen. Chá verde em pó japonês (Matcha) diluído em leite vaporizado, doce e herbáceo.', price: '18.50', quantity: 999999, unitMeasure: 'UN', imageUrl: 'assets/img/img8.jpg' },

            // Acessórios
            { id: '3fadb581-3b89-4a72-9957-e777d931b16b', categoryId: ACESSORIOS, name: 'Prensa Francesa de Vidro', description: 'Cafeteira clássica de 600ml em vidro borossilicato para extrações ricas em óleos essenciais.', price: '149.90', quantity: 999999, unitMeasure: 'UN', imageUrl: 'assets/img/img9.jpg' },
            { id: '0b39a095-df89-4f49-b258-30c7108850ec', categoryId: ACESSORIOS, name: 'Chaleira Bico de Ganso Inox', description: 'Controle total do fluxo de água. Essencial para métodos coados manuais como V60 e Chemex.', price: '220.00', quantity: 999999, unitMeasure: 'UN', imageUrl: 'assets/img/img10.jpg' },
            { id: 'f0a941e7-36aa-4438-a0e5-fc63a961e560', categoryId: ACESSORIOS, name: 'Moedor Manual de Cerâmica', description: 'Mós cônicas de cerâmica para uma moagem consistente e sem aquecer os grãos.', price: '189.90', quantity: 999999, unitMeasure: 'UN', imageUrl: 'assets/img/img11.jpg' },
            { id: 'e6a364d6-bbf1-4e09-acd4-630b22e81bb4', categoryId: ACESSORIOS, name: 'Balança Digital com Timer', description: 'Precisão de 0.1g e cronômetro integrado para garantir a receita perfeita em cada xícara.', price: '115.00', quantity: 999999, unitMeasure: 'UN', imageUrl: 'assets/img/img12.jpg' },
            { id: '4d19027e-c124-44ca-87ec-77e0294dcf74', categoryId: ACESSORIOS, name: 'Copo Térmico Parede Dupla', description: 'Mantém o café quente por até 4h sem queimar a mão por fora. Design minimalista.', price: '85.00', quantity: 999999, unitMeasure: 'UN', imageUrl: 'assets/img/img13.jpg' },
            { id: '4b65d988-c6ff-42e2-9712-87ac2d60201e', categoryId: ACESSORIOS, name: 'Filtro Hario V60 Vidro', description: 'O famoso método japonês com ranhuras em espiral para extrações limpas e equilibradas.', price: '135.00', quantity: 999999, unitMeasure: 'UN', imageUrl: 'assets/img/img14.jpg' },
            { id: '27c4d899-becb-4546-af0b-8953f3d68134', categoryId: ACESSORIOS, name: 'Tamper 58mm Madeira Nobre', description: 'Aperte o pó no porta-filtro com precisão. Base em inox flat e cabo ergonômico.', price: '160.00', quantity: 999999, unitMeasure: 'UN', imageUrl: 'assets/img/img15.jpg' },
            { id: '9e1f131e-3d25-4682-9a97-f72ff5669b80', categoryId: ACESSORIOS, name: 'Jarra Leiteira Pitcher', description: 'Jarra de inox (350ml) com bico perfeito para treinar e criar desenhos incríveis de Latte Art.', price: '75.00', quantity: 999999, unitMeasure: 'UN', imageUrl: 'assets/img/img16.jpg' },
            { id: '08d78398-ce75-477a-956b-1033e99fd469', categoryId: ACESSORIOS, name: 'Aeropress Original', description: 'Versátil e indestrutível. Uma mistura de imersão e pressão que faz o melhor café para viagens.', price: '320.00', quantity: 999999, unitMeasure: 'UN', imageUrl: 'assets/img/img17.jpg' },
            { id: '69ee394b-db02-4875-bd9c-382b7284b8f8', categoryId: ACESSORIOS, name: 'Kit Filtros de Papel (100un)', description: 'Filtros naturais não branqueados que não deixam gosto residual de papel no seu café.', price: '35.00', quantity: 999999, unitMeasure: 'KIT', imageUrl: 'assets/img/img18.jpg' },

            // Lifestyle
            { id: '0942487f-6519-4116-a6fe-8692b966f9d8', categoryId: LIFESTYLE, name: 'Pelúcia Grão de Café Kawaii', description: 'Um grão de café de pelúcia superfofo de 20cm com olhinhos e bochechas rosadas.', price: '65.00', quantity: 999999, unitMeasure: 'UN', imageUrl: 'assets/img/img19.jpg' },
            { id: 'd8dde74c-a015-466b-8b84-d93243870360', categoryId: LIFESTYLE, name: 'Caneca Capivara Barista', description: 'Cerâmica artesanal com uma ilustração exclusiva de uma capivara coando café.', price: '55.00', quantity: 999999, unitMeasure: 'UN', imageUrl: 'assets/img/img20.jpg' },
            { id: '551380e0-38c8-4f4e-86b9-079d734ba0cb', categoryId: LIFESTYLE, name: 'Pin de Metal Latte Art', description: 'Broche esmaltado para enfeitar mochilas, jaquetas e o seu avental de barista.', price: '25.00', quantity: 999999, unitMeasure: 'UN', imageUrl: 'assets/img/img21.jpg' },
            { id: 'e4651455-7cea-47b1-8b86-2831e0f3babb', categoryId: LIFESTYLE, name: 'Ecobag Powered by Coffee', description: 'Sacola de algodão sustentável com alças reforçadas e estampa tipográfica.', price: '45.00', quantity: 999999, unitMeasure: 'UN', imageUrl: 'assets/img/img22.jpg' },
            { id: '4a7dd9a8-b376-4159-8c51-cffcafa5dfa6', categoryId: LIFESTYLE, name: 'Colherzinha Pata de Gato', description: 'Colher de sobremesa/café em inox com detalhe de cerâmica imitando uma patinha de gato.', price: '18.90', quantity: 999999, unitMeasure: 'UN', imageUrl: 'assets/img/img23.jpg' },
            { id: 'be99f1bf-0ba8-4be2-bba8-a05601c60368', categoryId: LIFESTYLE, name: 'Chaveiro Mini Prensa Francesa', description: 'Uma miniatura perfeita de cafeteira para te acompanhar nas chaves de casa.', price: '22.00', quantity: 999999, unitMeasure: 'UN', imageUrl: 'assets/img/img24.jpg' },
            { id: '6ee16d7c-e47a-4213-bd19-93a043b40fde', categoryId: LIFESTYLE, name: 'Vela Aromática Vanilla Latte', description: 'Transforme sua casa numa cafeteria! Vela de cera de soja que queima por 30 horas.', price: '79.90', quantity: 999999, unitMeasure: 'UN', imageUrl: 'assets/img/img25.jpg' },
            { id: '47aea5df-ceb3-4369-ab61-99289a166588', categoryId: LIFESTYLE, name: 'Adesivos Fofos de Cafeteria', description: "Cartela com 15 adesivos à prova d'água para colar no notebook ou na garrafa térmica.", price: '15.00', quantity: 999999, unitMeasure: 'KIT', imageUrl: 'assets/img/img26.jpg' },
            { id: '87551dec-8ad6-46fe-a4fc-921624d81644', categoryId: LIFESTYLE, name: 'Garrafa Térmica Gatinho 300ml', description: 'Garrafa compacta com tampa em formato de orelhas de gato. Para levar o café com muito charme.', price: '89.90', quantity: 999999, unitMeasure: 'UN', imageUrl: 'assets/img/img27.jpg' },
        ];

        const categoryItems = categories.map((c) => ({
            PK: S(`CAT#${c.id}`),
            SK: S('META'),
            itemType: S('CATEGORY'),
            id: S(c.id),
            name: S(c.name),
            description: S(c.description),
            active: BOOL(true),
            createdAt: S(NOW),
            updatedAt: S(NOW),
        }));

        const productItems = products.map((p) => ({
            PK: S(`CAT#${p.categoryId}`),
            SK: S(`PROD#${p.id}`),
            GSI1PK: S(`PROD#${p.id}`),
            GSI1SK: S(`CAT#${p.categoryId}`),
            itemType: S('PRODUCT'),
            id: S(p.id),
            name: S(p.name),
            description: S(p.description),
            quantity: N(String(p.quantity)),
            unitMeasure: S(p.unitMeasure),
            price: N(p.price),
            imageUrl: S(p.imageUrl),
            categoryId: S(p.categoryId),
            active: BOOL(true),
            createdAt: S(NOW),
            updatedAt: S(NOW),
        }));

        // Itens do seed antigo (categoria "Bebidas Quentes" + 6 produtos) a remover.
        // São no-ops caso já não existam; mantêm a tabela convergente.
        const oldCategoryId = '28b747b8-c6fc-4e57-9754-4445dca70b68';
        const oldProductIds = [
            '6c358c03-04a4-40dc-be6d-fb54f18087d1',
            'b15a3ab3-a506-4f8c-b304-48e94776cb8b',
            '8f9d45ed-1783-4798-8377-a381422c8cb2',
            '7597546e-257b-47fa-8350-637fe9e08754',
            'c4c0bb0f-685d-4c83-b090-f6610bc2dd85',
            'bd1ec914-5602-4409-88f4-d8f9a0ba8048',
        ];
        const deleteRequests = [
            { PK: S(`CAT#${oldCategoryId}`), SK: S('META') },
            ...oldProductIds.map((id) => ({ PK: S(`CAT#${oldCategoryId}`), SK: S(`PROD#${id}`) })),
        ];

        const writes = [
            ...deleteRequests.map((Key) => ({ DeleteRequest: { Key } })),
            ...categoryItems.map((Item) => ({ PutRequest: { Item } })),
            ...productItems.map((Item) => ({ PutRequest: { Item } })),
        ];

        // BatchWriteItem aceita até 25 requisições por chamada; dividimos em lotes.
        const CHUNK = 25;
        const chunks: Array<typeof writes> = [];
        for (let i = 0; i < writes.length; i += CHUNK) {
            chunks.push(writes.slice(i, i + CHUNK));
        }

        chunks.forEach((chunk, idx) => {
            const seed = new cr.AwsCustomResource(this, `SeedData${idx}`, {
                resourceType: 'Custom::SeedDynamoDb',
                installLatestAwsSdk: false,
                onCreate: {
                    service: 'dynamodb',
                    action: 'BatchWriteItem',
                    parameters: {
                        RequestItems: { [table.tableName]: chunk },
                    },
                    physicalResourceId: cr.PhysicalResourceId.of(`ai-r-coffee-seed-v2-${idx}`),
                },
                onUpdate: {
                    service: 'dynamodb',
                    action: 'BatchWriteItem',
                    parameters: {
                        RequestItems: { [table.tableName]: chunk },
                    },
                },
                policy: cr.AwsCustomResourcePolicy.fromSdkCalls({
                    resources: [table.tableArn],
                }),
            });

            // Garante que o seed só roda depois que a tabela existir.
            seed.node.addDependency(table);
        });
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
            // Sem prune: este deploy só adiciona/atualiza o config.js. Com o
            // padrão (prune=true) ele apagaria todo o restante do frontend
            // enviado pelo FrontendStack.DeploySite (a ApiStack é deployada
            // depois e apagaria o bucket inteiro, deixando só o config.js).
            prune: false,
        });
    }
}
