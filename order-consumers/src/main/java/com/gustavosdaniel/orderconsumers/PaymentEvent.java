package com.gustavosdaniel.orderconsumers;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

/**
 * Evento "pagamento confirmado" publicado pela API no tópico SNS.
 *
 * O corpo da mensagem SQS pode vir cru (com {@code rawMessageDelivery = true}) ou
 * embrulhado no envelope padrão do SNS; este parser lida com os dois casos.
 */
public class PaymentEvent {

    private static final ObjectMapper MAPPER = new ObjectMapper();

    private String eventId;
    private String type;
    private String orderId;
    private String sessionId;

    public PaymentEvent() {}

    public static PaymentEvent fromJson(String body) throws Exception {
        JsonNode root = MAPPER.readTree(body);

        // Envelope SNS (caso rawMessageDelivery esteja desligado).
        if (root.has("Type") && "Notification".equals(root.path("Type").asText()) && root.has("Message")) {
            root = MAPPER.readTree(root.path("Message").asText());
        }

        return MAPPER.treeToValue(root, PaymentEvent.class);
    }

    public String getEventId() {
        return eventId;
    }

    public void setEventId(String eventId) {
        this.eventId = eventId;
    }

    public String getType() {
        return type;
    }

    public void setType(String type) {
        this.type = type;
    }

    public String getOrderId() {
        return orderId;
    }

    public void setOrderId(String orderId) {
        this.orderId = orderId;
    }

    public String getSessionId() {
        return sessionId;
    }

    public void setSessionId(String sessionId) {
        this.sessionId = sessionId;
    }
}
