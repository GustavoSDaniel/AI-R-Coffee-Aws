package com.gustavosdaniel.orderconsumers;

import com.amazonaws.services.lambda.runtime.Context;
import com.amazonaws.services.lambda.runtime.RequestHandler;
import com.amazonaws.services.lambda.runtime.events.SQSBatchResponse;
import com.amazonaws.services.lambda.runtime.events.SQSEvent;
import software.amazon.awssdk.services.dynamodb.DynamoDbClient;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;
import software.amazon.awssdk.services.dynamodb.model.CancellationReason;
import software.amazon.awssdk.services.dynamodb.model.ConditionalCheckFailedException;
import software.amazon.awssdk.services.dynamodb.model.QueryRequest;
import software.amazon.awssdk.services.dynamodb.model.QueryResponse;
import software.amazon.awssdk.services.dynamodb.model.TransactionCanceledException;
import software.amazon.awssdk.services.dynamodb.model.TransactWriteItem;
import software.amazon.awssdk.services.dynamodb.model.TransactWriteItemsRequest;
import software.amazon.awssdk.services.dynamodb.model.Update;
import software.amazon.awssdk.services.dynamodb.model.UpdateItemRequest;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * Consumidor {@code confirm-order} (Java puro, sem Spring).
 *
 * Recebe o evento "pagamento confirmado" e, numa transação {@code TransactWriteItems}:
 * <ol>
 *   <li>marca o pedido {@code PENDING -> PAID} (condição {@code status = PENDING});</li>
 *   <li>decrementa o estoque de cada item (condição {@code quantity >= n}).</li>
 * </ol>
 *
 * Retorna {@link SQSBatchResponse} (a fonte usa {@code reportBatchItemFailures}):
 * cada registro é processado em isolamento e apenas {@code messageId}s de falhas
 * transitórias são devolvidos para reentrega. Erros permanentes de negócio são
 * confirmados (ack) sem retry infinito:
 * <ul>
 *   <li>pedido já {@code PAID} (reenvio/corrida) → idempotente, ack;</li>
 *   <li>falta de estoque pós-pagamento → marca {@code FAILED} e ack.</li>
 * </ul>
 */
public class ConfirmOrderHandler implements RequestHandler<SQSEvent, SQSBatchResponse> {

    private static final String GSI1 = "GSI1";
    private static final String ITEM_TYPE_ORDER = "ORDER";
    private static final String STATUS_PENDING = "PENDING";
    private static final String STATUS_PAID = "PAID";
    private static final String STATUS_FAILED = "FAILED";
    private static final String CODE_CONDITIONAL_CHECK_FAILED = "ConditionalCheckFailed";

    private final DynamoDbClient ddb;
    private final String tableName;

    public ConfirmOrderHandler() {
        this(DynamoDbClient.builder().build(), System.getenv("DYNAMODB_TABLE_NAME"));
    }

    // Construtor de teste: permite injetar um client mockado.
    ConfirmOrderHandler(DynamoDbClient ddb, String tableName) {
        this.ddb = ddb;
        this.tableName = tableName;
    }

    @Override
    public SQSBatchResponse handleRequest(SQSEvent event, Context context) {
        List<SQSBatchResponse.BatchItemFailure> failures = new ArrayList<>();
        for (SQSEvent.SQSMessage message : event.getRecords()) {
            try {
                PaymentEvent payment = PaymentEvent.fromJson(message.getBody());
                process(payment);
            } catch (Exception e) {
                // Falha transitória (DynamoDB indisponível, conflito de transação, etc.):
                // devolve o messageId para o SQS reentregar apenas esta mensagem.
                context.getLogger().log("Falha transitória na mensagem " + message.getMessageId()
                        + ": " + e.getMessage() + "\n");
                failures.add(new SQSBatchResponse.BatchItemFailure(message.getMessageId()));
            }
        }
        return new SQSBatchResponse(failures);
    }

    private void process(PaymentEvent payment) {
        String orderId = payment.getOrderId();

        Map<String, AttributeValue> order = findOrder(orderId);
        if (!STATUS_PENDING.equals(order.get("status").s())) {
            // Reenvio idempotente: pedido já confirmado/em outro estado.
            return;
        }

        List<Map<String, AttributeValue>> lines = findOrderItems(orderId);

        List<TransactWriteItem> transacts = new ArrayList<>();
        transacts.add(confirmOrderUpdate(order.get("PK").s(), order.get("SK").s()));

        for (Map<String, AttributeValue> line : lines) {
            transacts.add(decrementStockUpdate(
                    line.get("categoryId").s(),
                    line.get("productId").s(),
                    Integer.parseInt(line.get("quantity").n())
            ));
        }

        try {
            ddb.transactWriteItems(TransactWriteItemsRequest.builder()
                    .transactItems(transacts)
                    .build());
        } catch (TransactionCanceledException e) {
            if (isOrderAlreadyPaid(e)) {
                // Corrida entre duas execuções: outra já confirmou o pedido. Idempotente.
                return;
            }
            if (isStockShortage(e)) {
                // Falta de estoque pós-pagamento: erro permanente. Marca FAILED e ack
                // (sem retry infinito). O status FAILED é o da OrderStatus da API.
                try {
                    markFailed(order.get("PK").s(), order.get("SK").s());
                } catch (ConditionalCheckFailedException race) {
                    // Outra execução já mudou o status; nada a fazer.
                }
                return;
            }
            // Conflito transitório (TransactionConflict/Throttling): propaga para retry.
            throw e;
        }
    }

    private boolean isOrderAlreadyPaid(TransactionCanceledException e) {
        List<CancellationReason> reasons = e.cancellationReasons();
        // reasons[0] é a confirmação do pedido (primeiro item da transação).
        return reasons != null && !reasons.isEmpty()
                && CODE_CONDITIONAL_CHECK_FAILED.equals(reasons.get(0).code());
    }

    private boolean isStockShortage(TransactionCanceledException e) {
        List<CancellationReason> reasons = e.cancellationReasons();
        if (reasons == null || reasons.isEmpty()) {
            return false;
        }
        // reasons[1..] são os decrementos de estoque.
        return reasons.stream().skip(1)
                .anyMatch(r -> CODE_CONDITIONAL_CHECK_FAILED.equals(r.code()));
    }

    private void markFailed(String pk, String sk) {
        ddb.updateItem(UpdateItemRequest.builder()
                .tableName(tableName)
                .key(Map.of("PK", s(pk), "SK", s(sk)))
                // Remove o TTL junto: FAILED é estado terminal pós-pagamento e o
                // pedido não deve expirar da tabela.
                .updateExpression("SET #status = :failed, updatedAt = :now REMOVE ttl")
                .conditionExpression("#status = :pending")
                .expressionAttributeNames(Map.of("#status", "status"))
                .expressionAttributeValues(Map.of(
                        ":failed", s(STATUS_FAILED),
                        ":now", s(Instant.now().toString()),
                        ":pending", s(STATUS_PENDING)
                ))
                .build());
    }

    private TransactWriteItem confirmOrderUpdate(String pk, String sk) {
        return TransactWriteItem.builder()
                .update(Update.builder()
                        .tableName(tableName)
                        .key(Map.of(
                                "PK", s(pk),
                                "SK", s(sk)
                        ))
                        // `status` é palavra reservada do DynamoDB: usa alias #status
                        // com expressionAttributeNames. REMOVE ttl: o pedido PAID é
                        // definitivo e não deve mais expirar (o TTL era só para
                        // PENDING abandonado).
                        .updateExpression("SET #status = :paid, updatedAt = :now REMOVE ttl")
                        .conditionExpression("#status = :pending")
                        .expressionAttributeNames(Map.of("#status", "status"))
                        .expressionAttributeValues(Map.of(
                                ":paid", s(STATUS_PAID),
                                ":now", s(Instant.now().toString()),
                                ":pending", s(STATUS_PENDING)
                        ))
                        .build())
                .build();
    }

    private TransactWriteItem decrementStockUpdate(String categoryId, String productId, int quantity) {
        return TransactWriteItem.builder()
                .update(Update.builder()
                        .tableName(tableName)
                        .key(Map.of(
                                "PK", s("CAT#" + categoryId),
                                "SK", s("PROD#" + productId)
                        ))
                        .updateExpression("SET quantity = quantity - :n")
                        .conditionExpression("quantity >= :n")
                        .expressionAttributeValues(Map.of(
                                ":n", n(quantity)
                        ))
                        .build())
                .build();
    }

    private Map<String, AttributeValue> findOrder(String orderId) {
        QueryResponse response = ddb.query(QueryRequest.builder()
                .tableName(tableName)
                .indexName(GSI1)
                .keyConditionExpression("GSI1PK = :pk")
                .expressionAttributeValues(Map.of(
                        ":pk", s("ORDER#" + orderId)
                ))
                .build());

        return response.items().stream()
                .filter(i -> ITEM_TYPE_ORDER.equals(i.get("itemType").s()))
                .findFirst()
                .orElseThrow(() -> new IllegalStateException("Pedido não encontrado: " + orderId));
    }

    private List<Map<String, AttributeValue>> findOrderItems(String orderId) {
        QueryResponse response = ddb.query(QueryRequest.builder()
                .tableName(tableName)
                .keyConditionExpression("PK = :pk AND begins_with(SK, :sk)")
                .expressionAttributeValues(Map.of(
                        ":pk", s("ORDER#" + orderId),
                        ":sk", s("ITEM#")
                ))
                .build());

        return response.items();
    }

    private static AttributeValue s(String value) {
        return AttributeValue.builder().s(value).build();
    }

    private static AttributeValue n(int value) {
        return AttributeValue.builder().n(String.valueOf(value)).build();
    }
}
