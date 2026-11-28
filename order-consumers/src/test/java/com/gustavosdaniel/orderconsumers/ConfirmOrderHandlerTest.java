package com.gustavosdaniel.orderconsumers;

import com.amazonaws.services.lambda.runtime.Context;
import com.amazonaws.services.lambda.runtime.LambdaLogger;
import com.amazonaws.services.lambda.runtime.events.SQSEvent;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import software.amazon.awssdk.services.dynamodb.DynamoDbClient;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;
import software.amazon.awssdk.services.dynamodb.model.QueryRequest;
import software.amazon.awssdk.services.dynamodb.model.QueryResponse;
import software.amazon.awssdk.services.dynamodb.model.TransactWriteItemsRequest;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class ConfirmOrderHandlerTest {

    @Mock
    private DynamoDbClient ddb;

    @Mock
    private Context context;

    @Mock
    private LambdaLogger logger;

    private final String tableName = "ai-r-coffee";

    private Map<String, AttributeValue> order(String status) {
        return Map.of(
                "PK", s("USER#sub-1"),
                "SK", s("ORDER#o1"),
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
                .thenReturn(QueryResponse.builder().items(order("PAID")).build());

        ConfirmOrderHandler handler = new ConfirmOrderHandler(ddb, tableName);
        handler.handleRequest(event(), context);

        verify(ddb, never()).transactWriteItems(any(TransactWriteItemsRequest.class));
    }

    @Test
    void pendingOrder_confirmsAndDecrementsStock() {
        when(ddb.query(any(QueryRequest.class)))
                .thenReturn(QueryResponse.builder().items(order("PENDING")).build())
                .thenReturn(QueryResponse.builder().items(orderLine(2)).build());

        ConfirmOrderHandler handler = new ConfirmOrderHandler(ddb, tableName);
        handler.handleRequest(event(), context);

        ArgumentCaptor<TransactWriteItemsRequest> captor =
                ArgumentCaptor.forClass(TransactWriteItemsRequest.class);
        verify(ddb).transactWriteItems(captor.capture());

        // 1 update de confirmação (PENDING -> PAID) + 1 update de estoque.
        assertThat(captor.getValue().transactItems()).hasSize(2);
    }

    @Test
    void missingOrder_throws() {
        when(context.getLogger()).thenReturn(logger);
        when(ddb.query(any(QueryRequest.class)))
                .thenReturn(QueryResponse.builder().items(List.of()).build());

        ConfirmOrderHandler handler = new ConfirmOrderHandler(ddb, tableName);

        assertThatThrownBy(() -> handler.handleRequest(event(), context))
                .hasRootCauseInstanceOf(IllegalStateException.class)
                .hasMessageContaining("Pedido não encontrado");
    }

    private SQSEvent event() {
        SQSEvent.SQSMessage message = new SQSEvent.SQSMessage();
        message.setBody("{\"eventId\":\"evt_1\",\"type\":\"checkout.session.completed\","
                + "\"orderId\":\"o1\",\"sessionId\":\"cs_test_1\"}");

        SQSEvent event = new SQSEvent();
        event.setRecords(List.of(message));
        return event;
    }

    private static AttributeValue s(String value) {
        return AttributeValue.builder().s(value).build();
    }

    private static AttributeValue n(int value) {
        return AttributeValue.builder().n(String.valueOf(value)).build();
    }
}
