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
import software.amazon.awssdk.services.dynamodb.model.QueryRequest;
import software.amazon.awssdk.services.dynamodb.model.QueryResponse;
import software.amazon.awssdk.services.sesv2.SesV2Client;
import software.amazon.awssdk.services.sesv2.model.SendEmailRequest;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class SendEmailHandlerTest {

    @Mock
    private DynamoDbClient ddb;

    @Mock
    private SesV2Client ses;

    @Mock
    private Context context;

    @Mock
    private LambdaLogger logger;

    private final String tableName = "ai-r-coffee";
    private final String fromEmail = "no-reply@example.com";

    @Test
    void sendsEmailToCustomer() {
        Map<String, AttributeValue> order = Map.of(
                "itemType", AttributeValue.builder().s("ORDER").build(),
                "email", AttributeValue.builder().s("cliente@example.com").build()
        );
        when(ddb.query(any(QueryRequest.class)))
                .thenReturn(QueryResponse.builder().items(order).build());

        SendEmailHandler handler = new SendEmailHandler(ddb, ses, tableName, fromEmail);
        handler.handleRequest(event(), null);

        ArgumentCaptor<SendEmailRequest> captor = ArgumentCaptor.forClass(SendEmailRequest.class);
        verify(ses).sendEmail(captor.capture());
        assertThat(captor.getValue().destination().toAddresses())
                .containsExactly("cliente@example.com");
        assertThat(captor.getValue().fromEmailAddress()).isEqualTo(fromEmail);
    }

    @Test
    void orderWithoutEmail_reportsFailureWithoutThrowing() {
        when(context.getLogger()).thenReturn(logger);
        when(ddb.query(any(QueryRequest.class)))
                .thenReturn(QueryResponse.builder().items(List.of()).build());

        SendEmailHandler handler = new SendEmailHandler(ddb, ses, tableName, fromEmail);

        SQSBatchResponse response = handler.handleRequest(event(), context);

        assertThat(response.getBatchItemFailures())
                .extracting(SQSBatchResponse.BatchItemFailure::getItemIdentifier)
                .containsExactly("msg-1");
    }

    private SQSEvent event() {
        SQSEvent.SQSMessage message = new SQSEvent.SQSMessage();
        message.setMessageId("msg-1");
        message.setBody("{\"eventId\":\"evt_1\",\"type\":\"checkout.session.completed\","
                + "\"orderId\":\"o1\",\"sessionId\":\"cs_test_1\"}");

        SQSEvent event = new SQSEvent();
        event.setRecords(List.of(message));
        return event;
    }
}
