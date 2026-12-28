import * as cdk from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { FrontendStack } from '../lib/frontend-stack';
import { IdentityStack } from '../lib/identity-stack';
import { DatabaseStack } from '../lib/database-stack';
import { EventsStack } from '../lib/events-stack';
import { ApiStack } from '../lib/api-stack';

test('ApiStack configura throttle, access log e retenção de logs', () => {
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

  const template = Template.fromStack(stack);

  // LogGroup explícito da Lambda (retenção 14 dias, sem `logRetention`).
  template.hasResourceProperties('AWS::Logs::LogGroup', {
    LogGroupName: '/aws/lambda/ai-r-coffee-api',
    RetentionInDays: 14,
  });

  // Log de acesso do API Gateway (retenção 14 dias).
  template.hasResourceProperties('AWS::Logs::LogGroup', {
    LogGroupName: '/aws/apigateway/ai-r-coffee-api',
    RetentionInDays: 14,
  });

  // Stage $default com throttle padrão (20 req/s, burst 40) + access log.
  template.hasResourceProperties('AWS::ApiGatewayV2::Stage', {
    StageName: '$default',
    AutoDeploy: true,
    DefaultRouteSettings: {
      ThrottlingBurstLimit: 40,
      ThrottlingRateLimit: 20,
    },
    AccessLogSettings: {
      DestinationArn: Match.anyValue(),
      Format: Match.anyValue(),
    },
  });

  // Throttle mais restritivo por rota em checkout/orders/busca. O webhook
  // /webhook/stripe NÃO aparece aqui: herda o padrão do stage (não agressivo).
  template.hasResourceProperties('AWS::ApiGatewayV2::Stage', {
    RouteSettings: {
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
    },
  });

  // As rotas explícitas (checkout/orders/busca) coexistem com o catch-all /{proxy+}.
  template.hasResourceProperties('AWS::ApiGatewayV2::Route', {
    RouteKey: 'POST /api/v1/checkout/session',
  });
  template.hasResourceProperties('AWS::ApiGatewayV2::Route', {
    RouteKey: 'GET /api/v1/orders/{orderId}',
  });
  template.hasResourceProperties('AWS::ApiGatewayV2::Route', {
    RouteKey: 'GET /api/v1/search',
  });
});
