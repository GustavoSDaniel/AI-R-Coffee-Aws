import * as cdk from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { DatabaseStack } from '../lib/database-stack';

test('DatabaseStack cria tabela single-table com GSI invertido e on-demand', () => {
  const app = new cdk.App();
  const stack = new DatabaseStack(app, 'AirCoffee-Database', {
    env: { account: '123456789012', region: 'us-east-1' },
  });

  const template = Template.fromStack(stack);

  // Tabela principal com PK/SK e billing on-demand
  // (TableV2 sintetiza como GlobalTable com réplica única quando a região é conhecida)
  template.hasResourceProperties('AWS::DynamoDB::GlobalTable', {
    TableName: 'ai-r-coffee',
    BillingMode: 'PAY_PER_REQUEST',
    KeySchema: [
      { AttributeName: 'PK', KeyType: 'HASH' },
      { AttributeName: 'SK', KeyType: 'RANGE' },
    ],
  });

  // GSI invertido (GSI1PK/GSI1SK) para buscas por produto/usuário/pedido
  template.hasResourceProperties('AWS::DynamoDB::GlobalTable', {
    GlobalSecondaryIndexes: [
      {
        IndexName: 'GSI1',
        KeySchema: [
          { AttributeName: 'GSI1PK', KeyType: 'HASH' },
          { AttributeName: 'GSI1SK', KeyType: 'RANGE' },
        ],
        Projection: { ProjectionType: 'ALL' },
      },
    ],
  });

  // Dados de negócio: RETAIN (não destruir em `cdk destroy`)
  template.hasResource('AWS::DynamoDB::GlobalTable', {
    DeletionPolicy: 'Retain',
    UpdateReplacePolicy: 'Retain',
  });

  // TTL habilitado no atributo "ttl" (habilita a expiração sem substituir a
  // tabela; usado só em pedidos PENDING).
  template.hasResourceProperties('AWS::DynamoDB::GlobalTable', {
    TimeToLiveSpecification: {
      AttributeName: 'ttl',
      Enabled: true,
    },
  });
});
