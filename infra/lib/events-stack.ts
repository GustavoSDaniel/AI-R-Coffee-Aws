import * as cdk from 'aws-cdk-lib';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as subscriptions from 'aws-cdk-lib/aws-sns-subscriptions';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as iam from 'aws-cdk-lib/aws-iam';
import { SqsEventSource } from 'aws-cdk-lib/aws-lambda-event-sources';
import { Construct } from 'constructs';
import * as path from 'path';

export interface EventsStackProps extends cdk.StackProps {
    table: dynamodb.ITableV2;
    sesFromEmail: string;
}

/**
 * Fase E — barramento de eventos do checkout.
 *
 * SNS "orders" (fan-out) alimenta duas filas SQS, cada uma com DLQ, e cada fila
 * dispara um consumidor Java puro (RequestHandler, sem Spring) empacotado no
 * mesmo fat jar:
 *
 *   SNS orders
 *     ├── SQS order-confirmed  ── Lambda confirm-order  (TransactWriteItems)
 *     └── SQS notify-customer  ── Lambda send-email     (SES)
 *
 * Os dois consumidores usam o MESMO artefato (order-consumers/target/order-consumers.jar)
 * com handlers distintos — um único build, cold start reduzido, jars pequenos.
 *
 * Referência: docs/MIGRATION_PLAN.md §6 e §9 (Fase E, itens 11-13).
 */
export class EventsStack extends cdk.Stack {
    public readonly topic: sns.ITopic;

    constructor(scope: Construct, id: string, props: EventsStackProps) {
        super(scope, id, props);

        const jarPath = path.join(__dirname, '../../order-consumers/target/order-consumers.jar');
        const code = lambda.Code.fromAsset(jarPath);

        // ── Tópico de eventos de pedido ─────────────────────────────────────
        this.topic = new sns.Topic(this, 'OrdersTopic', {
            topicName: 'ai-r-coffee-orders',
            displayName: 'Eventos de pedido AI/R Coffee',
        });

        // ── Filas + DLQs ────────────────────────────────────────────────────
        const orderConfirmed = this.queue('OrderConfirmed', 'ai-r-coffee-order-confirmed');
        const notifyCustomer = this.queue('NotifyCustomer', 'ai-r-coffee-notify-customer');

        // rawMessageDelivery: entrega o JSON do evento "cru" (sem o envelope SNS),
        // evitando o parser de envelope no consumidor e reduzindo tamanho.
        this.topic.addSubscription(new subscriptions.SqsSubscription(orderConfirmed, {
            rawMessageDelivery: true,
        }));
        this.topic.addSubscription(new subscriptions.SqsSubscription(notifyCustomer, {
            rawMessageDelivery: true,
        }));

        // ── Consumidor 1: confirm-order (baixa estoque + PAID) ─────────────
        const confirmOrder = new lambda.Function(this, 'ConfirmOrderFunction', {
            description: 'Confirma pedido (PENDING -> PAID) e baixa estoque via TransactWriteItems',
            runtime: lambda.Runtime.JAVA_21,
            architecture: lambda.Architecture.X86_64,
            handler: 'com.gustavosdaniel.orderconsumers.ConfirmOrderHandler::handleRequest',
            code,
            memorySize: 512,
            timeout: cdk.Duration.seconds(30),
            environment: {
                DYNAMODB_TABLE_NAME: props.table.tableName,
            },
        });
        confirmOrder.addEventSource(new SqsEventSource(orderConfirmed, {
            batchSize: 10,
            reportBatchItemFailures: true,
        }));
        props.table.grantReadWriteData(confirmOrder);

        // ── Consumidor 2: send-email (SES) ─────────────────────────────────
        const sendEmail = new lambda.Function(this, 'SendEmailFunction', {
            description: 'Envia e-mail de confirmação do pedido via SES',
            runtime: lambda.Runtime.JAVA_21,
            architecture: lambda.Architecture.X86_64,
            handler: 'com.gustavosdaniel.orderconsumers.SendEmailHandler::handleRequest',
            code,
            memorySize: 512,
            timeout: cdk.Duration.seconds(30),
            environment: {
                DYNAMODB_TABLE_NAME: props.table.tableName,
                SES_FROM_EMAIL: props.sesFromEmail,
            },
        });
        sendEmail.addEventSource(new SqsEventSource(notifyCustomer, {
            batchSize: 10,
            reportBatchItemFailures: true,
        }));
        props.table.grantReadData(sendEmail);
        sendEmail.addToRolePolicy(new iam.PolicyStatement({
            actions: ['ses:SendEmail', 'ses:SendRawEmail'],
            resources: ['*'], // SES não separa por identidade em IAM de forma granular no envio
        }));

        new cdk.CfnOutput(this, 'OrdersTopicArn', { value: this.topic.topicArn });
    }

    /**
     * Fila SQS + DLQ associada. A DLQ retém as mensagens por 14 dias para
     * reprocessamento manual, isolando falhas de um consumidor sem derrubar o outro.
     */
    private queue(id: string, name: string): sqs.Queue {
        const dlq = new sqs.Queue(this, `${id}Dlq`, {
            queueName: `${name}-dlq`,
            retentionPeriod: cdk.Duration.days(14),
        });

        return new sqs.Queue(this, `${id}Queue`, {
            queueName: name,
            visibilityTimeout: cdk.Duration.seconds(30),
            deadLetterQueue: {
                queue: dlq,
                maxReceiveCount: 3,
            },
        });
    }
}
