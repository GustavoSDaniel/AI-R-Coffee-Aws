import * as cdk from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { DatabaseStack } from '../lib/database-stack';
import { EventsStack } from '../lib/events-stack';

test('EventsStack cria SNS fan-out, filas com DLQ e consumidores Java', () => {
  const app = new cdk.App();
  const database = new DatabaseStack(app, 'AirCoffee-Database', {
    env: { account: '123456789012', region: 'us-east-1' },
  });

  const stack = new EventsStack(app, 'AirCoffee-Events', {
    env: { account: '123456789012', region: 'us-east-1' },
    table: database.table,
    sesFromEmail: 'no-reply@example.com',
    alertEmail: 'alerts@example.com',
  });

  const template = Template.fromStack(stack);

  // Tópico SNS "orders" (ponto de entrada do fluxo orientado a eventos).
  template.hasResourceProperties('AWS::SNS::Topic', {
    TopicName: 'ai-r-coffee-orders',
  });  // 2 filas principais + 2 DLQs.
  template.resourceCountIs('AWS::SQS::Queue', 4);

  // As filas principais apontam para uma DLQ via RedrivePolicy, com visibility
  // timeout >= 6x o timeout da função (30s -> 180s), evitando reprocessar
  // mensagens ainda em execução quando há falha parcial (reportBatchItemFailures).
  template.hasResourceProperties('AWS::SQS::Queue', {
    QueueName: 'ai-r-coffee-order-confirmed',
    VisibilityTimeout: 180,
    RedrivePolicy: {
      maxReceiveCount: 3,
    },
  });
  template.hasResourceProperties('AWS::SQS::Queue', {
    QueueName: 'ai-r-coffee-notify-customer',
    VisibilityTimeout: 180,
    RedrivePolicy: {
      maxReceiveCount: 3,
    },
  });

  // Assinaturas SNS -> SQS com rawMessageDelivery (JSON cru, sem envelope SNS)
  // + assinatura de e-mail do tópico de alertas.
  template.resourceCountIs('AWS::SNS::Subscription', 3);
  template.hasResourceProperties('AWS::SNS::Subscription', {
    RawMessageDelivery: true,
  });

  // Dois consumidores Java 21 (confirm-order e send-email).
  template.hasResourceProperties('AWS::Lambda::Function', {
    Runtime: 'java21',
    Handler: 'com.gustavosdaniel.orderconsumers.ConfirmOrderHandler::handleRequest',
  });
  template.hasResourceProperties('AWS::Lambda::Function', {
    Runtime: 'java21',
    Handler: 'com.gustavosdaniel.orderconsumers.SendEmailHandler::handleRequest',
  });

  // Cada Lambda consome a fila com batch de 10 e reportBatchItemFailures (falha
  // parcial). Os DOIS event source mappings devem reportar apenas os messageIds
  // que falharam, nunca o lote inteiro.
  template.resourceCountIs('AWS::Lambda::EventSourceMapping', 2);
  template.hasResourceProperties('AWS::Lambda::EventSourceMapping', {
    BatchSize: 10,
    FunctionResponseTypes: ['ReportBatchItemFailures'],
  });
  const mappings = template.findResources('AWS::Lambda::EventSourceMapping');
  Object.values(mappings).forEach((mapping) => {
    expect(mapping.Properties.FunctionResponseTypes).toEqual(['ReportBatchItemFailures']);
  });

  // LogGroups explícitos (retenção 14 dias) nos dois consumidores — sem o
  // legado `logRetention`.
  template.hasResourceProperties('AWS::Logs::LogGroup', {
    LogGroupName: '/aws/lambda/ai-r-coffee-confirm-order',
    RetentionInDays: 14,
  });
  template.hasResourceProperties('AWS::Logs::LogGroup', {
    LogGroupName: '/aws/lambda/ai-r-coffee-send-email',
    RetentionInDays: 14,
  });

  // Tópico SNS de alertas com assinatura de e-mail (alertEmail).
  template.hasResourceProperties('AWS::SNS::Topic', {
    TopicName: 'ai-r-coffee-alerts',
  });
  template.hasResourceProperties('AWS::SNS::Subscription', {
    Protocol: 'email',
    Endpoint: 'alerts@example.com',
  });

  // Orçamento mensal de US$ 10 (COST/MONTHLY) com 4 notificações (50/80/100%
  // ACTUAL + 100% FORECASTED).
  template.hasResourceProperties('AWS::Budgets::Budget', {
    Budget: {
      BudgetType: 'COST',
      TimeUnit: 'MONTHLY',
      BudgetLimit: { Amount: 10, Unit: 'USD' },
    },
  });
  const budgets = template.findResources('AWS::Budgets::Budget');
  Object.values(budgets).forEach((budget) => {
    expect(budget.Properties.NotificationsWithSubscribers).toHaveLength(4);
  });

  // 1 alarme por DLQ: ApproximateNumberOfMessagesVisible >= 1.
  template.resourceCountIs('AWS::CloudWatch::Alarm', 2);
  template.hasResourceProperties('AWS::CloudWatch::Alarm', {
    MetricName: 'ApproximateNumberOfMessagesVisible',
    Namespace: 'AWS/SQS',
    ComparisonOperator: 'GreaterThanOrEqualToThreshold',
    Threshold: 1,
  });
});
