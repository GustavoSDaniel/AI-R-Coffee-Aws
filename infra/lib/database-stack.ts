import * as cdk from 'aws-cdk-lib';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import { Construct } from 'constructs';

/**
 * Persistência principal da loja em modelo single-table.
 *
 * Referência: docs/MIGRATION_PLAN.md §7 (Modelo de dados DynamoDB).
 *
 * A regra de ouro é modelar pelos padrões de acesso, não pelas entidades.
 * Todas as entidades convivem na mesma tabela, separadas por PK/SK:
 *
 *   Categoria        PK = CAT#<categoryId>   SK = META
 *   Produto          PK = CAT#<categoryId>   SK = PROD#<productId>
 *   Usuário (opc.)   PK = USER#<sub>         SK = META
 *   Pedido           PK = USER#<sub>         SK = ORDER#<id>
 *   Item do pedido   PK = ORDER#<id>         SK = ITEM#<productId>
 *
 * O GSI invertido (GSI1PK = SK, GSI1SK = PK) habilita buscas pelo "outro lado"
 * da relação (produto por id, usuário por e-mail, pedido por id) sem Scan.
 */
export class DatabaseStack extends cdk.Stack {
    public readonly table: dynamodb.TableV2;

    constructor(scope: Construct, id: string, props?: cdk.StackProps) {
        super(scope, id, props);

        this.table = new dynamodb.TableV2(this, 'MainTable', {
            tableName: 'ai-r-coffee',
            partitionKey: { name: 'PK', type: dynamodb.AttributeType.STRING },
            sortKey: { name: 'SK', type: dynamodb.AttributeType.STRING },

            // Custo "parado" ~US$ 0: sem capacidade provisionada, paga-se por requisição.
            billing: dynamodb.Billing.onDemand(),

            // Chave de propriedade da DynamoDB (sem custo de KMS).
            encryption: dynamodb.TableEncryptionV2.dynamoOwnedKey(),

            // Dados de negócio: nunca destruir em `cdk destroy`.
            removalPolicy: cdk.RemovalPolicy.RETAIN,

            // Backup contínuo — custo desprezível nessa escala, proteção valiosa.
            pointInTimeRecoverySpecification: {
                pointInTimeRecoveryEnabled: true,
            },

            // TTL da tabela: habilita a expiração automática SEM substituir a
            // tabela (atributo adicionado via TimeToLiveSpecification). Só é
            // preenchido em pedidos PENDING (24h, casado com a sessão Stripe);
            // o confirm-order remove o atributo ao marcar PAID. Catálogo/estoque
            // nunca carregam o atributo.
            timeToLiveAttribute: 'ttl',

            globalSecondaryIndexes: [
                {
                    indexName: 'GSI1',
                    partitionKey: { name: 'GSI1PK', type: dynamodb.AttributeType.STRING },
                    sortKey: { name: 'GSI1SK', type: dynamodb.AttributeType.STRING },
                },
            ],
        });

        new cdk.CfnOutput(this, 'TableName', { value: this.table.tableName });
        new cdk.CfnOutput(this, 'TableArn', { value: this.table.tableArn });
    }
}
