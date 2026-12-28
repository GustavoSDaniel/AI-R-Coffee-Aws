import * as cdk from 'aws-cdk-lib';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as subscriptions from 'aws-cdk-lib/aws-sns-subscriptions';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as budgets from 'aws-cdk-lib/aws-budgets';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as cw_actions from 'aws-cdk-lib/aws-cloudwatch-actions';
import { SqsEventSource } from 'aws-cdk-lib/aws-lambda-event-sources';
import { Construct } from 'constructs';
import * as path from 'path';

export interface EventsStackProps extends cdk.StackProps {
    table: dynamodb.ITableV2;
    sesFromEmail: string;
    // E-mail de alertas (orçamento + alarmes). Obrigatório: vem de
    // `-c alertEmail=...` ou da env ALERT_EMAIL — nunca hardcoded/commitado.
    alertEmail: string;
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
    /** Tópico de alertas (alarmes + orçamento). Exportado para o ApiStack
     *  anexar o alarme de erros da busca sem recriar o tópico. */
    public alertsTopic!: sns.ITopic;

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
        this.topic.addSubscription(new subscriptions.SqsSubscription(orderConfirmed.queue, {
            rawMessageDelivery: true,
        }));
        this.topic.addSubscription(new subscriptions.SqsSubscription(notifyCustomer.queue, {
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
            logGroup: new logs.LogGroup(this, 'ConfirmOrderLogGroup', {
                logGroupName: '/aws/lambda/ai-r-coffee-confirm-order',
                retention: logs.RetentionDays.TWO_WEEKS,
                removalPolicy: cdk.RemovalPolicy.DESTROY,
            }),
            environment: {
                DYNAMODB_TABLE_NAME: props.table.tableName,
            },
        });
        confirmOrder.addEventSource(new SqsEventSource(orderConfirmed.queue, {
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
            logGroup: new logs.LogGroup(this, 'SendEmailLogGroup', {
                logGroupName: '/aws/lambda/ai-r-coffee-send-email',
                retention: logs.RetentionDays.TWO_WEEKS,
                removalPolicy: cdk.RemovalPolicy.DESTROY,
            }),
            environment: {
                DYNAMODB_TABLE_NAME: props.table.tableName,
                SES_FROM_EMAIL: props.sesFromEmail,
            },
        });
        sendEmail.addEventSource(new SqsEventSource(notifyCustomer.queue, {
            batchSize: 10,
            reportBatchItemFailures: true,
        }));
        props.table.grantReadData(sendEmail);
        sendEmail.addToRolePolicy(new iam.PolicyStatement({
            actions: ['ses:SendEmail', 'ses:SendRawEmail'],
            resources: ['*'], // SES não separa por identidade em IAM de forma granular no envio
        }));

        this.addMonitoring(props.alertEmail, [orderConfirmed.dlq, notifyCustomer.dlq]);

        new cdk.CfnOutput(this, 'OrdersTopicArn', { value: this.topic.topicArn });
    }

    /**
     * Alerting: orçamento mensal de US$ 10 + alarmes de DLQ.
     *
     * - Tópico SNS `ai-r-coffee-alerts` com assinatura de e-mail (o mesmo
     *   `alertEmail`). Os alarmes de DLQ publicam aqui.
     * - Orçamento AWS Budgets (COST/MONTHLY, US$ 10) com notificações de 50%,
     *   80%, 100% (ACTUAL) e 100% (FORECASTED) direto por e-mail. Usa EMAIL
     *   (não SNS) para evitar a policy de tópico que o budgets exige em SNS.
     * - 1 alarme por DLQ: mensagens visíveis >= 1 → tópico de alerta. Custo de
     *   cada alarme: ~US$ 0,10/mês (fora do free tier de 10 alarmes).
     */
    private addMonitoring(alertEmail: string, dlqs: sqs.Queue[]): void {
        const alertTopic = new sns.Topic(this, 'AlertTopic', {
            topicName: 'ai-r-coffee-alerts',
            displayName: 'Alertas AI/R Coffee',
        });
        alertTopic.addSubscription(new subscriptions.EmailSubscription(alertEmail));
        this.alertsTopic = alertTopic;

        new budgets.CfnBudget(this, 'MonthlyBudget', {
            budget: {
                budgetType: 'COST',
                timeUnit: 'MONTHLY',
                budgetLimit: { amount: 10, unit: 'USD' },
            },
            notificationsWithSubscribers: [
                this.budgetNotification('ACTUAL', 50, alertEmail),
                this.budgetNotification('ACTUAL', 80, alertEmail),
                this.budgetNotification('ACTUAL', 100, alertEmail),
                this.budgetNotification('FORECASTED', 100, alertEmail),
            ],
        });

        dlqs.forEach((dlq, i) => {
            new cloudwatch.Alarm(this, `DlqAlarm${i}`, {
                alarmName: `ai-r-coffee-dlq-${i}`,
                metric: dlq.metricApproximateNumberOfMessagesVisible({
                    statistic: 'Maximum',
                    period: cdk.Duration.minutes(1),
                }),
                threshold: 1,
                evaluationPeriods: 1,
                comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
                treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
            }).addAlarmAction(new cw_actions.SnsAction(alertTopic));
        });
    }

    private budgetNotification(notificationType: string, threshold: number, alertEmail: string) {
        return {
            notification: {
                notificationType,
                comparisonOperator: 'GREATER_THAN',
                threshold,
                thresholdType: 'PERCENTAGE',
            },
            subscribers: [{ subscriptionType: 'EMAIL', address: alertEmail }],
        };
    }

    /**
     * Fila SQS + DLQ associada. A DLQ retém as mensagens por 14 dias para
     * reprocessamento manual, isolando falhas de um consumidor sem derrubar o outro.
     */
    private queue(id: string, name: string): { queue: sqs.Queue; dlq: sqs.Queue } {
        const dlq = new sqs.Queue(this, `${id}Dlq`, {
            queueName: `${name}-dlq`,
            retentionPeriod: cdk.Duration.days(14),
        });

        const queue = new sqs.Queue(this, `${id}Queue`, {
            queueName: name,
            // >= 6x o timeout da função (30s) — evita reprocessar mensagens ainda
            // em execução quando o reportBatchItemFailures devolve uma falha parcial.
            visibilityTimeout: cdk.Duration.seconds(180),
            deadLetterQueue: {
                queue: dlq,
                maxReceiveCount: 3,
            },
        });

        return { queue, dlq };
    }
}
