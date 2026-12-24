package com.gustavosdaniel.orderconsumers;

import com.amazonaws.services.lambda.runtime.Context;
import com.amazonaws.services.lambda.runtime.RequestHandler;
import com.amazonaws.services.lambda.runtime.events.SQSBatchResponse;
import com.amazonaws.services.lambda.runtime.events.SQSEvent;
import software.amazon.awssdk.services.dynamodb.DynamoDbClient;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;
import software.amazon.awssdk.services.dynamodb.model.QueryRequest;
import software.amazon.awssdk.services.dynamodb.model.QueryResponse;
import software.amazon.awssdk.services.sesv2.SesV2Client;
import software.amazon.awssdk.services.sesv2.model.Body;
import software.amazon.awssdk.services.sesv2.model.Content;
import software.amazon.awssdk.services.sesv2.model.Destination;
import software.amazon.awssdk.services.sesv2.model.EmailContent;
import software.amazon.awssdk.services.sesv2.model.Message;
import software.amazon.awssdk.services.sesv2.model.SendEmailRequest;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * Consumidor {@code send-email} (Java puro, sem Spring).
 *
 * Lê o pedido confirmado e dispara o e-mail de confirmação via SES. Falhas de
 * envio (ex.: SES em sandbox, destinatário não verificado) são devolvidas como
 * {@code messageId} no {@link SQSBatchResponse} (falha parcial), indo para a DLQ
 * após os retries — sem afetar o pedido, já confirmado pelo {@code confirm-order}.
 */
public class SendEmailHandler implements RequestHandler<SQSEvent, SQSBatchResponse> {

    private static final String GSI1 = "GSI1";
    private static final String ITEM_TYPE_ORDER = "ORDER";

    private final DynamoDbClient ddb;
    private final SesV2Client ses;
    private final String tableName;
    private final String fromEmail;

    public SendEmailHandler() {
        this(
                DynamoDbClient.builder().build(),
                SesV2Client.builder().build(),
                System.getenv("DYNAMODB_TABLE_NAME"),
                System.getenv("SES_FROM_EMAIL")
        );
    }

    // Construtor de teste: permite injetar clients mockados.
    SendEmailHandler(DynamoDbClient ddb, SesV2Client ses, String tableName, String fromEmail) {
        this.ddb = ddb;
        this.ses = ses;
        this.tableName = tableName;
        this.fromEmail = fromEmail;
    }

    @Override
    public SQSBatchResponse handleRequest(SQSEvent event, Context context) {
        List<SQSBatchResponse.BatchItemFailure> failures = new ArrayList<>();
        for (SQSEvent.SQSMessage message : event.getRecords()) {
            try {
                PaymentEvent payment = PaymentEvent.fromJson(message.getBody());
                send(payment);
            } catch (Exception e) {
                context.getLogger().log("Falha transitória ao enviar e-mail da mensagem "
                        + message.getMessageId() + ": " + e.getMessage() + "\n");
                failures.add(new SQSBatchResponse.BatchItemFailure(message.getMessageId()));
            }
        }
        return new SQSBatchResponse(failures);
    }

    private void send(PaymentEvent payment) {
        String orderId = payment.getOrderId();

        QueryResponse response = ddb.query(QueryRequest.builder()
                .tableName(tableName)
                .indexName(GSI1)
                .keyConditionExpression("GSI1PK = :pk")
                .expressionAttributeValues(Map.of(
                        ":pk", AttributeValue.builder().s("ORDER#" + orderId).build()
                ))
                .build());

        String email = response.items().stream()
                .filter(i -> ITEM_TYPE_ORDER.equals(i.get("itemType").s()))
                .map(i -> i.get("email").s())
                .findFirst()
                .orElseThrow(() -> new IllegalStateException("Pedido sem e-mail: " + orderId));

        ses.sendEmail(SendEmailRequest.builder()
                .fromEmailAddress(fromEmail)
                .destination(Destination.builder().toAddresses(email).build())
                .content(EmailContent.builder()
                        .simple(Message.builder()
                                .subject(Content.builder()
                                        .data("Pedido confirmado — AI/R Coffee")
                                        .build())
                                .body(Body.builder()
                                        .text(Content.builder()
                                                .data("Seu pedido #" + orderId + " foi confirmado. "
                                                        + "Obrigado por escolher a AI/R Coffee!")
                                                .build())
                                        .build())
                                .build())
                        .build())
                .build());
    }
}
