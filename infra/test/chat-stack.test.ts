import * as cdk from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { FrontendStack } from '../lib/frontend-stack';
import { IdentityStack } from '../lib/identity-stack';
import { DatabaseStack } from '../lib/database-stack';
import { EventsStack } from '../lib/events-stack';
import { RagStack } from '../lib/rag-stack';
import { ApiStack } from '../lib/api-stack';

test('ChatStack: rota, throttle, IAM mínimo, log e alarme do assistente', () => {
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
  const rag = new RagStack(app, 'AirCoffee-Rag', { env });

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
    knowledgeBaseId: rag.knowledgeBaseId,
    knowledgeBaseArn: rag.knowledgeBaseArn,
  });

  const template = Template.fromStack(stack);

  // Rota explícita POST /api/v1/chat.
  template.hasResourceProperties('AWS::ApiGatewayV2::Route', {
    RouteKey: 'POST /api/v1/chat',
  });

  // Throttle mais restritivo: 2 req/s, burst 5.
  template.hasResourceProperties('AWS::ApiGatewayV2::Stage', {
    RouteSettings: Match.objectLike({
      'POST /api/v1/chat': {
        ThrottlingBurstLimit: 5,
        ThrottlingRateLimit: 2,
      },
    }),
  });

  // Lambda do chat com runtime Node 22, env do modelo + interruptor de emergência.
  template.hasResourceProperties('AWS::Lambda::Function', {
    Handler: 'index.handler',
    Runtime: 'nodejs22.x',
    Environment: {
      Variables: Match.objectLike({
        CHAT_MODEL_ID: 'amazon.nova-micro-v1:0',
        CHAT_ENABLED: 'true',
        RAG_KB_ID: Match.anyValue(),
      }),
    },
  });

  // LogGroup explícito com retenção de 14 dias.
  template.hasResourceProperties('AWS::Logs::LogGroup', {
    LogGroupName: '/aws/lambda/ai-r-coffee-chat',
    RetentionInDays: 14,
  });

  // Alarme de erros do chat.
  template.hasResourceProperties('AWS::CloudWatch::Alarm', {
    AlarmName: 'ai-r-coffee-chat-errors',
  });

  // IAM mínimo: InvokeModel SÓ nos dois modelos configurados + Retrieve na KB.
  template.hasResourceProperties('AWS::IAM::Policy', {
    PolicyDocument: {
      Statement: Match.arrayWith([
        Match.objectLike({
          Action: 'bedrock:InvokeModel',
          Resource: Match.arrayWith([
            'arn:aws:bedrock:us-east-1::foundation-model/amazon.nova-micro-v1:0',
            'arn:aws:bedrock:us-east-1::foundation-model/amazon.titan-embed-text-v2:0',
          ]),
        }),
        Match.objectLike({
          Action: 'bedrock:Retrieve',
          Resource: Match.anyValue(),
        }),
      ]),
    },
  });
});
