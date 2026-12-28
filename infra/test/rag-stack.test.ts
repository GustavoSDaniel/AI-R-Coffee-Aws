import * as cdk from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { RagStack } from '../lib/rag-stack';

function synth() {
  const app = new cdk.App();
  const stack = new RagStack(app, 'AirCoffee-Rag', {
    env: { account: '123456789012', region: 'us-east-1' },
  });
  return Template.fromStack(stack);
}

test('rag: bucket S3 comum (source) privado + vector bucket S3 Vectors dedicado', () => {
  const template = synth();

  // O bucket de origem é um S3 comum — privado e com SSE-S3.
  template.resourceCountIs('AWS::S3::Bucket', 1);
  const docsBuckets = template.findResources('AWS::S3::Bucket', {
    Properties: {
      PublicAccessBlockConfiguration: Match.objectLike({
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      }),
      BucketEncryption: Match.objectLike({
        ServerSideEncryptionConfiguration: [
          Match.objectLike({
            ServerSideEncryptionByDefault: Match.objectLike({ SSEAlgorithm: 'AES256' }),
          }),
        ],
      }),
    },
  });
  expect(Object.keys(docsBuckets)).toHaveLength(1);

  // O vector store é um vector bucket S3 Vectors (não um S3 comum).
  template.resourceCountIs('AWS::S3Vectors::VectorBucket', 1);
});

test('rag: índice vetorial float32, cosine, 1024 dims, ligado ao vector bucket', () => {
  const template = synth();
  template.hasResourceProperties('AWS::S3Vectors::Index', {
    DataType: 'float32',
    Dimension: 1024,
    DistanceMetric: 'cosine',
    IndexName: 'ai-r-coffee-rag-index',
    VectorBucketArn: Match.anyValue(),
  });
});

test('rag: Knowledge Base VECTOR com indexArn do índice S3 Vectors e Titan V2 1024 dims', () => {
  const template = synth();
  template.hasResourceProperties('AWS::Bedrock::KnowledgeBase', {
    KnowledgeBaseConfiguration: Match.objectLike({
      Type: 'VECTOR',
      VectorKnowledgeBaseConfiguration: Match.objectLike({
        EmbeddingModelArn:
          'arn:aws:bedrock:us-east-1::foundation-model/amazon.titan-embed-text-v2:0',
        EmbeddingModelConfiguration: Match.objectLike({
          BedrockEmbeddingModelConfiguration: Match.objectLike({ Dimensions: 1024 }),
        }),
      }),
    }),
    StorageConfiguration: Match.objectLike({
      Type: 'S3_VECTORS',
      S3VectorsConfiguration: Match.objectLike({
        IndexArn: Match.anyValue(),
      }),
    }),
  });
});

test('rag: Data Source S3 com chunking fixo de 300 tokens e 20% de sobreposição', () => {
  const template = synth();
  template.hasResourceProperties('AWS::Bedrock::DataSource', {
    DataSourceConfiguration: Match.objectLike({
      Type: 'S3',
      S3Configuration: Match.objectLike({ BucketArn: Match.anyValue() }),
    }),
    VectorIngestionConfiguration: Match.objectLike({
      ChunkingConfiguration: Match.objectLike({
        ChunkingStrategy: 'FIXED_SIZE',
        FixedSizeChunkingConfiguration: Match.objectLike({
          MaxTokens: 300,
          OverlapPercentage: 20,
        }),
      }),
    }),
    DataDeletionPolicy: 'DELETE',
  });
});

test('rag: role assume bedrock, InvokeModel restrito ao modelo e s3vectors no índice', () => {
  const template = synth();
  template.hasResourceProperties('AWS::IAM::Role', {
    AssumeRolePolicyDocument: Match.objectLike({
      Statement: Match.arrayWith([
        Match.objectLike({
          Action: 'sts:AssumeRole',
          Effect: 'Allow',
          Principal: Match.objectLike({ Service: 'bedrock.amazonaws.com' }),
        }),
      ]),
    }),
    // Permissões inline (Policies) — InvokeModel restrito ao Titan V2 e
    // s3vectors restrito ao índice (sem `s3:*` no vector store).
    Policies: Match.arrayWith([
      Match.objectLike({
        PolicyDocument: Match.objectLike({
          Statement: Match.arrayWith([
            Match.objectLike({
              Effect: 'Allow',
              Action: 'bedrock:InvokeModel',
              Resource:
                'arn:aws:bedrock:us-east-1::foundation-model/amazon.titan-embed-text-v2:0',
            }),
            Match.objectLike({
              Effect: 'Allow',
              Action: Match.arrayWith([
                's3vectors:PutVectors',
                's3vectors:GetVectors',
                's3vectors:DeleteVectors',
                's3vectors:QueryVectors',
                's3vectors:GetIndex',
              ]),
              Resource: Match.anyValue(),
            }),
          ]),
        }),
      }),
    ]),
  });
});

test('rag: outputs expõem KB id, data source id, bucket de origem e vector bucket', () => {
  const template = synth();
  template.hasOutput('KnowledgeBaseId', {});
  template.hasOutput('DataSourceId', {});
  template.hasOutput('RagDocsBucketName', {});
  template.hasOutput('VectorBucketArn', {});
});
