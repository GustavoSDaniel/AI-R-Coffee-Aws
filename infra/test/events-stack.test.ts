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
  });

  const template = Template.fromStack(stack);

  // Tópico SNS "orders" (ponto de entrada do fluxo orientado a eventos).
  template.hasResourceProperties('AWS::SNS::Topic', {
    TopicName: 'ai-r-coffee-orders',
  });

  // 2 filas principais + 2 DLQs.
  template.resourceCountIs('AWS::SQS::Queue', 4);

  // As filas principais apontam para uma DLQ via RedrivePolicy.
  template.hasResourceProperties('AWS::SQS::Queue', {
    QueueName: 'ai-r-coffee-order-confirmed',
    RedrivePolicy: {
      maxReceiveCount: 3,
    },
  });
  template.hasResourceProperties('AWS::SQS::Queue', {
    QueueName: 'ai-r-coffee-notify-customer',
    RedrivePolicy: {
      maxReceiveCount: 3,
    },
  });

  // Assinaturas SNS -> SQS com rawMessageDelivery (JSON cru, sem envelope SNS).
  template.resourceCountIs('AWS::SNS::Subscription', 2);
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

  // Cada Lambda consome a fila com batch de 10 e reportBatchItemFailures.
  template.resourceCountIs('AWS::Lambda::EventSourceMapping', 2);
  template.hasResourceProperties('AWS::Lambda::EventSourceMapping', {
    BatchSize: 10,
    FunctionResponseTypes: ['ReportBatchItemFailures'],
  });
});
