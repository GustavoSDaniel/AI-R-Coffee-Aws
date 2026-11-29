package com.gustavosdaniel.orderconsumers;

import com.amazonaws.services.lambda.runtime.Context;
import com.amazonaws.services.lambda.runtime.RequestHandler;
import com.amazonaws.services.lambda.runtime.events.SQSEvent;
import software.amazon.awssdk.services.dynamodb.DynamoDbClient;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;
import software.amazon.awssdk.services.dynamodb.model.QueryRequest;
import software.amazon.awssdk.services.dynamodb.model.QueryResponse;
import software.amazon.awssdk.services.dynamodb.model.TransactWriteItem;
import software.amazon.awssdk.services.dynamodb.model.TransactWriteItemsRequest;
import software.amazon.awssdk.services.dynamodb.model.Update;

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
 * Idempotência: se o pedido já estiver {@code PAID} (reenvio do webhook), o handler
 * retorna sem fazer nada. Falhas de transação propagam a exceção para a DLQ via SQS.
 */
public class ConfirmOrderHandler implements RequestHandler<SQSEvent, String> {

    private static final String GSI1 = "GSI1";
    private static final String ITEM_TYPE_ORDER = "ORDER";
    private static final String STATUS_PENDING = "PENDING";
    private static final String STATUS_PAID = "PAID";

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
    public String handleRequest(SQSEvent event, Context context) {
        int processed = 0;
        for (SQSEvent.SQSMessage message : event.getRecords()) {
            try {
                PaymentEvent payment = PaymentEvent.fromJson(message.getBody());
                process(payment);
                processed++;
            } catch (Exception e) {
                context.getLogger().log("Falha ao processar mensagem: " + e.getMessage() + "\n");
                throw new RuntimeException(e);
            }
        }
        return "Processed " + processed + " message(s)";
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

        ddb.transactWriteItems(TransactWriteItemsRequest.builder()
                .transactItems(transacts)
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
                        // com expressionAttributeNames.
                        .updateExpression("SET #status = :paid, updatedAt = :now")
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
