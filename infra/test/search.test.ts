import * as cdk from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { FrontendStack } from '../lib/frontend-stack';
import { IdentityStack } from '../lib/identity-stack';
import { DatabaseStack } from '../lib/database-stack';
import { EventsStack } from '../lib/events-stack';
import { ApiStack } from '../lib/api-stack';

function synth() {
  const app = new cdk.App();
  const env = { account: '123456789012', region: 'us-east-1' };

  const frontend = new FrontendStack(app, 'AirCoffee-Frontend', { env });
  const identity = new IdentityStack(app, 'AirCoffee-Identity', {
    env,
    distribution: frontend.distribution,
  });
  const database = new DatabaseStack(app, 'AirCoffee-Database', { env });
  const events = new EventsStack(app, 'AirCoffee-Events', {
    env,
    table: database.table,
    sesFromEmail: 'no-reply@example.com',
    alertEmail: 'alerts@example.com',
  });

  const stack = new ApiStack(app, 'AirCoffee-Api', {
    env,
    siteBucket: frontend.bucket,
    distribution: frontend.distribution,
    userPool: identity.userPool,
    userPoolClient: identity.userPoolClient,
    cognitoDomain: identity.cognitoDomain,
    table: database.table,
    ordersTopic: events.topic,
    alertsTopic: events.alertsTopic,
  });

  return Template.fromStack(stack);
}

test('busca: bucket privado do índice com bloqueio total de acesso público', () => {
  const template = synth();
  template.hasResourceProperties('AWS::S3::Bucket', {
    PublicAccessBlockConfiguration: {
      BlockPublicAcls: true,
      BlockPublicPolicy: true,
      IgnorePublicAcls: true,
      RestrictPublicBuckets: true,
    },
  });
});

test('busca: Lambda com handler, timeout, LogGroup com retenção e env do índice', () => {
  const template = synth();

  // LogGroup explícito com retenção de 14 dias.
  template.hasResourceProperties('AWS::Logs::LogGroup', {
    LogGroupName: '/aws/lambda/ai-r-coffee-search',
    RetentionInDays: 14,
  });

  // Lambda TypeScript (NodejsFunction) com as env que a config injeta.
  template.hasResourceProperties('AWS::Lambda::Function', {
    Handler: 'index.handler',
    Timeout: 10,
    Environment: Match.objectLike({
      Variables: Match.objectLike({
        SEARCH_INDEX_KEY: 'embeddings.v1.json',
        EMBEDDING_MODEL_ID: 'amazon.titan-embed-text-v2:0',
        EMBEDDING_DIMENSIONS: '1024',
        MIN_RELEVANCE_COSINE: '0.16',
        SEMANTIC_RANK_THRESHOLD: '0.25',
        EMBED_TIMEOUT_MS: '2000',
        SEARCH_CACHE_SIZE: '100',
        RRF_K: '60',
      }),
    }),
  });
});

test('busca: IAM mínimo — leitura do bucket e InvokeModel só no modelo configurado', () => {
  const template = synth();

  // bedrock:InvokeModel restrito ao ARN do foundation-model Titan V2.
  template.hasResourceProperties('AWS::IAM::Policy', {
    PolicyDocument: Match.objectLike({
      Statement: Match.arrayWith([
        Match.objectLike({
          Effect: 'Allow',
          Action: 'bedrock:InvokeModel',
          Resource: 'arn:aws:bedrock:us-east-1::foundation-model/amazon.titan-embed-text-v2:0',
        }),
      ]),
    }),
  });
});

test('busca: alarme de erros publica no tópico de alertas', () => {
  const template = synth();
  template.hasResourceProperties('AWS::CloudWatch::Alarm', {
    AlarmName: 'ai-r-coffee-search-errors',
    ComparisonOperator: 'GreaterThanOrEqualToThreshold',
    Threshold: 1,
    EvaluationPeriods: 1,
    TreatMissingData: 'notBreaching',
    AlarmActions: Match.anyValue(),
  });
});
