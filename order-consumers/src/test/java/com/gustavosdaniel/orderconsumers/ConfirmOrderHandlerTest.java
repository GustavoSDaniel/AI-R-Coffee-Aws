package com.gustavosdaniel.orderconsumers;

import com.amazonaws.services.lambda.runtime.Context;
import com.amazonaws.services.lambda.runtime.LambdaLogger;
import com.amazonaws.services.lambda.runtime.events.SQSBatchResponse;
import com.amazonaws.services.lambda.runtime.events.SQSEvent;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import software.amazon.awssdk.services.dynamodb.DynamoDbClient;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;
import software.amazon.awssdk.services.dynamodb.model.CancellationReason;
import software.amazon.awssdk.services.dynamodb.model.QueryRequest;
import software.amazon.awssdk.services.dynamodb.model.QueryResponse;
import software.amazon.awssdk.services.dynamodb.model.TransactionCanceledException;
import software.amazon.awssdk.services.dynamodb.model.TransactWriteItemsRequest;
import software.amazon.awssdk.services.dynamodb.model.UpdateItemRequest;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class ConfirmOrderHandlerTest {

    private static final String GSI1 = "GSI1";

    @Mock
    private DynamoDbClient ddb;

    @Mock
    private Context context;

    @Mock
    private LambdaLogger logger;

    private final String tableName = "ai-r-coffee";

    private Map<String, AttributeValue> order(String orderId, String status) {
        return Map.of(
                "PK", s("USER#sub-1"),
                "SK", s("ORDER#" + orderId),
                "itemType", s("ORDER"),
                "status", s(status)
        );
    }

    private Map<String, AttributeValue> orderLine(int quantity) {
        return Map.of(
                "categoryId", s("cat-1"),
                "productId", s("prod-1"),
                "quantity", n(quantity)
        );
    }

    @Test
    void alreadyPaid_isIdempotent() {
        when(ddb.query(any(QueryRequest.class)))
                .thenReturn(QueryResponse.builder().items(order("o1", "PAID")).build());

        ConfirmOrderHandler handler = new ConfirmOrderHandler(ddb, tableName);
        handler.handleRequest(event(), context);

        verify(ddb, never()).transactWriteItems(any(TransactWriteItemsRequest.class));
    }

    @Test
    void pendingOrder_confirmsAndDecrementsStock() {
        when(ddb.query(any(QueryRequest.class)))
                .thenReturn(QueryResponse.builder().items(order("o1", "PENDING")).build())
                .thenReturn(QueryResponse.builder().items(orderLine(2)).build());

        ConfirmOrderHandler handler = new ConfirmOrderHandler(ddb, tableName);
        handler.handleRequest(event(), context);

        ArgumentCaptor<TransactWriteItemsRequest> captor =
                ArgumentCaptor.forClass(TransactWriteItemsRequest.class);
        verify(ddb).transactWriteItems(captor.capture());

        // 1 update de confirmação (PENDING -> PAID) + 1 update de estoque.
        assertThat(captor.getValue().transactItems()).hasSize(2);
        // A confirmação remove o TTL (o pedido PAID não deve mais expirar).
        assertThat(captor.getValue().transactItems().get(0).update().updateExpression())
                .contains("REMOVE ttl");
    }

    @Test
    void missingOrder_reportsFailureWithoutThrowing() {
        when(context.getLogger()).thenReturn(logger);
        when(ddb.query(any(QueryRequest.class)))
                .thenReturn(QueryResponse.builder().items(List.of()).build());

        ConfirmOrderHandler handler = new ConfirmOrderHandler(ddb, tableName);

        SQSBatchResponse response = handler.handleRequest(event(), context);

        assertThat(response.getBatchItemFailures())
                .extracting(SQSBatchResponse.BatchItemFailure::getItemIdentifier)
                .containsExactly("msg-1");
    }

    @Test
    void batchOfThree_onlySecondFails_returnsOnlySecond() {
        when(context.getLogger()).thenReturn(logger);

        when(ddb.query(any(QueryRequest.class))).thenAnswer(inv -> {
            QueryRequest req = inv.getArgument(0);
            String orderId = req.expressionAttributeValues().get(":pk").s()
                    .substring("ORDER#".length());
            if (GSI1.equals(req.indexName())) {
                return QueryResponse.builder().items(order(orderId, "PENDING")).build();
            }
            return QueryResponse.builder().items(orderLine(1)).build();
        });

        when(ddb.transactWriteItems(any(TransactWriteItemsRequest.class))).thenAnswer(inv -> {
            TransactWriteItemsRequest req = inv.getArgument(0);
            String sk = req.transactItems().get(0).update().key().get("SK").s();
            if ("ORDER#o2".equals(sk)) {
                throw new RuntimeException("DynamoDB indisponível (falha transitória)");
            }
            return null;
        });

        ConfirmOrderHandler handler = new ConfirmOrderHandler(ddb, tableName);
        SQSBatchResponse response = handler.handleRequest(batchEvent(), context);

        assertThat(response.getBatchItemFailures())
                .extracting(SQSBatchResponse.BatchItemFailure::getItemIdentifier)
                .containsExactly("msg-2");
    }

    @Test
    void insufficientStock_marksFailedAndAcksWithoutRetry() {
        when(ddb.query(any(QueryRequest.class)))
                .thenReturn(QueryResponse.builder().items(order("o1", "PENDING")).build())
                .thenReturn(QueryResponse.builder().items(orderLine(5)).build());

        when(ddb.transactWriteItems(any(TransactWriteItemsRequest.class)))
                .thenThrow(TransactionCanceledException.builder()
                        .message("Transação cancelada")
                        .cancellationReasons(List.of(
                                CancellationReason.builder().code("None").build(),
                                CancellationReason.builder().code("ConditionalCheckFailed").build()
                        ))
                        .build());

        ConfirmOrderHandler handler = new ConfirmOrderHandler(ddb, tableName);
        SQSBatchResponse response = handler.handleRequest(event(), context);

        // Erro permanente de negócio: marca FAILED e faz ack (sem retry).
        assertThat(response.getBatchItemFailures()).isEmpty();

        ArgumentCaptor<UpdateItemRequest> captor = ArgumentCaptor.forClass(UpdateItemRequest.class);
        verify(ddb).updateItem(captor.capture());
        assertThat(captor.getValue().expressionAttributeValues().get(":failed").s())
                .isEqualTo("FAILED");
    }

    private SQSEvent event() {
        SQSEvent event = new SQSEvent();
        event.setRecords(List.of(message("msg-1", "o1")));
        return event;
    }

    private SQSEvent batchEvent() {
        SQSEvent event = new SQSEvent();
        event.setRecords(List.of(
                message("msg-1", "o1"),
                message("msg-2", "o2"),
                message("msg-3", "o3")
        ));
        return event;
    }

    private SQSEvent.SQSMessage message(String messageId, String orderId) {
        SQSEvent.SQSMessage message = new SQSEvent.SQSMessage();
        message.setMessageId(messageId);
        message.setBody("{\"eventId\":\"evt_" + orderId + "\",\"type\":\"checkout.session.completed\","
                + "\"orderId\":\"" + orderId + "\",\"sessionId\":\"cs_test_1\"}");
        return message;
    }

    private static AttributeValue s(String value) {
        return AttributeValue.builder().s(value).build();
    }

    private static AttributeValue n(int value) {
        return AttributeValue.builder().n(String.valueOf(value)).build();
    }
}
