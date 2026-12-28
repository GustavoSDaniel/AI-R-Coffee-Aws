import * as cdk from 'aws-cdk-lib';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as s3vectors from 'aws-cdk-lib/aws-s3vectors';
import * as s3deploy from 'aws-cdk-lib/aws-s3-deployment';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as bedrock from 'aws-cdk-lib/aws-bedrock';
import { Construct } from 'constructs';
import * as path from 'path';

export interface RagStackProps extends cdk.StackProps {
    /** Modelo de embeddings (BEDROCK.md §2 / decisão D5). Default Titan V2. */
    embeddingModelId?: string;
    /** Dimensão do vetor (Titan V2: 256/512/1024). Default 1024 — ver search/config.ts. */
    embeddingDimensions?: number;
}

/**
 * Desafio 2, Parte B — RAG sobre a documentação da loja.
 *
 * Base de conhecimento do Bedrock no modo customer-managed com **S3 Vectors**
 * (decisão D1 do PLANO.md): o índice vetorial vive num **vector bucket S3
 * Vectors** (namespace `s3vectors`), sem OpenSearch Serverless (custo mínimo).
 *
 * ⚠️ Atenção: o vector store do S3 Vectors NÃO é um bucket S3 comum. Ele é um
 * recurso dedicado do serviço `s3vectors` (ARN `arn:aws:s3vectors:...`). Usar
 * um `s3.Bucket` comum como `vectorBucketArn` faz o Bedrock rejeitar a KB com
 * "The vector store must be in the same region as the knowledge base" (o ARN
 * de bucket comum não carrega região). Por isso esta stack usa
 * `s3vectors.CfnVectorBucket` + `s3vectors.CfnIndex`.
 *
 * Recursos:
 *  - bucket S3 comum privado (source) + BucketDeployment de `rag-docs/`.
 *  - `CfnVectorBucket` (vector bucket S3 Vectors, sempre privado e SSE-S3).
 *  - `CfnIndex` (índice vetorial `float32`, cosine, dim = modelo de embeddings).
 *  - role de serviço com privilégio mínimo (InvokeModel no modelo configurado +
 *    leitura do source S3 + s3vectors:Put/Get/Delete/Query/GetIndex no índice).
 *  - `CfnKnowledgeBase` (VECTOR, `indexArn` apontando para o índice) e
 *    `CfnDataSource` (S3 + chunking fixo).
 *
 * Destruição: `RemovalPolicy.DESTROY` em todos os recursos. A ordem correta é
 * garantida pelas dependências do CloudFormation (bucket → índice → KB →
 * data source): o data source e a KB saem primeiro, depois o índice (que apaga
 * os vetores) e por fim o vector bucket — que só pode ser removido **vazio**
 * ("You can only delete empty vector buckets").
 */
export class RagStack extends cdk.Stack {
    /** ID da Knowledge Base (consumido pelo ApiStack para a rota /chat). */
    public readonly knowledgeBaseId: string;
    /** ARN da Knowledge Base (para a IAM `bedrock:Retrieve` da Lambda de chat). */
    public readonly knowledgeBaseArn: string;

    constructor(scope: Construct, id: string, props: RagStackProps) {
        super(scope, id, props);

        const modelId = props.embeddingModelId ?? 'amazon.titan-embed-text-v2:0';
        const dimensions = props.embeddingDimensions ?? 1024;
        const embeddingModelArn = `arn:aws:bedrock:${this.region}::foundation-model/${modelId}`;
        const indexName = 'ai-r-coffee-rag-index';

        // ── Bucket de origem (documentos Markdown) — bucket S3 comum ───────
        const docsBucket = new s3.Bucket(this, 'RagDocsBucket', {
            blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
            encryption: s3.BucketEncryption.S3_MANAGED,
            enforceSSL: true,
            removalPolicy: cdk.RemovalPolicy.DESTROY,
            autoDeleteObjects: true,
        });

        new s3deploy.BucketDeployment(this, 'DeployRagDocs', {
            sources: [s3deploy.Source.asset(path.join(__dirname, '../../rag-docs'))],
            destinationBucket: docsBucket,
        });

        // ── Vector bucket (S3 Vectors) + índice vetorial ───────────────────
        // O vector bucket é SEMPRE privado (Block Public Access não pode ser
        // desativado) e usa SSE-S3 (AES256) por padrão.
        const vectorBucket = new s3vectors.CfnVectorBucket(this, 'VectorBucket', {
            vectorBucketName: 'ai-r-coffee-rag-vectors',
        });
        vectorBucket.applyRemovalPolicy(cdk.RemovalPolicy.DESTROY);

        const vectorIndex = new s3vectors.CfnIndex(this, 'VectorIndex', {
            dataType: 'float32',
            dimension: dimensions,
            distanceMetric: 'cosine',
            indexName,
            vectorBucketArn: vectorBucket.attrVectorBucketArn,
        });
        vectorIndex.applyRemovalPolicy(cdk.RemovalPolicy.DESTROY);

        // ── Role de serviço da KB (privilégio mínimo) ───────────────────────
        // Permissões INLINE (fazem parte do próprio recurso da role): evita o
        // gap de tempo em que a role já existe mas a policy anexa (recurso
        // separado) ainda não foi propagada — o que fazia o Bedrock falhar
        // `InvokeModel` na criação da KB.
        const kbRole = new iam.Role(this, 'KnowledgeBaseRole', {
            assumedBy: new iam.ServicePrincipal('bedrock.amazonaws.com'),
            inlinePolicies: {
                KnowledgeBasePolicy: new iam.PolicyDocument({
                    statements: [
                        new iam.PolicyStatement({
                            actions: ['bedrock:InvokeModel'],
                            resources: [embeddingModelArn],
                        }),
                        // Leitura do bucket de origem (documentos Markdown).
                        new iam.PolicyStatement({
                            actions: ['s3:GetObject', 's3:ListBucket'],
                            resources: [docsBucket.bucketArn, `${docsBucket.bucketArn}/*`],
                        }),
                        // Leitura/escrita no índice vetorial (namespace s3vectors).
                        // Política oficial da AWS (kb-permissions → S3 Vectors).
                        new iam.PolicyStatement({
                            actions: [
                                's3vectors:PutVectors',
                                's3vectors:GetVectors',
                                's3vectors:DeleteVectors',
                                's3vectors:QueryVectors',
                                's3vectors:GetIndex',
                            ],
                            resources: [vectorIndex.attrIndexArn],
                        }),
                    ],
                }),
            },
        });

        // ── Knowledge Base (VECTOR + índice S3 Vectors) ─────────────────────
        const kb = new bedrock.CfnKnowledgeBase(this, 'KnowledgeBase', {
            name: 'ai-r-coffee-rag-kb',
            description: 'Base de conhecimento da loja AI/R Coffee (políticas, catálogo e guia de preparo)',
            roleArn: kbRole.roleArn,
            knowledgeBaseConfiguration: {
                type: 'VECTOR',
                vectorKnowledgeBaseConfiguration: {
                    embeddingModelArn,
                    embeddingModelConfiguration: {
                        bedrockEmbeddingModelConfiguration: { dimensions },
                    },
                },
            },
            storageConfiguration: {
                type: 'S3_VECTORS',
                s3VectorsConfiguration: {
                    // Índice criado explicitamente acima (CfnIndex); passamos
                    // apenas o ARN. `indexName`+`vectorBucketArn` também
                    // funciona (Bedrock cria o índice), mas o índice explícito
                    // fixa dimension/distanceMetric e a role não precisa de
                    // permissões de criação no bucket.
                    indexArn: vectorIndex.attrIndexArn,
                },
            },
        });

        // ── Data Source (S3) com chunking fixo 300 tokens / 20% sobreposição ─
        // O chunk de ~300 tokens (~1 parágrafo) mantém cada resposta do FAQ
        // autocontida dentro de um chunk e a sobreposição de 20% evita cortar
        // a frase que atravessa a fronteira entre chunks (ver RAG.md).
        const dataSource = new bedrock.CfnDataSource(this, 'DataSource', {
            name: 'ai-r-coffee-rag-docs',
            knowledgeBaseId: kb.attrKnowledgeBaseId,
            dataSourceConfiguration: {
                type: 'S3',
                s3Configuration: {
                    bucketArn: docsBucket.bucketArn,
                },
            },
            vectorIngestionConfiguration: {
                chunkingConfiguration: {
                    chunkingStrategy: 'FIXED_SIZE',
                    fixedSizeChunkingConfiguration: {
                        maxTokens: 300,
                        overlapPercentage: 20,
                    },
                },
            },
            dataDeletionPolicy: 'DELETE',
        });

        new cdk.CfnOutput(this, 'KnowledgeBaseId', { value: kb.attrKnowledgeBaseId });
        new cdk.CfnOutput(this, 'DataSourceId', { value: dataSource.attrDataSourceId });
        new cdk.CfnOutput(this, 'RagDocsBucketName', { value: docsBucket.bucketName });
        new cdk.CfnOutput(this, 'VectorBucketArn', { value: vectorBucket.attrVectorBucketArn });

        this.knowledgeBaseId = kb.attrKnowledgeBaseId;
        this.knowledgeBaseArn = kb.attrKnowledgeBaseArn;
    }
}
