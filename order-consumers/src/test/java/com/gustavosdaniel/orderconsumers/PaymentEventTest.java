package com.gustavosdaniel.orderconsumers;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class PaymentEventTest {

    @Test
    void fromJson_parsesRawBody() throws Exception {
        String body = "{\"eventId\":\"evt_1\",\"type\":\"checkout.session.completed\","
                + "\"orderId\":\"5e5b1c8a-1e1e-4a4a-9a9a-000000000001\",\"sessionId\":\"cs_test_1\"}";

        PaymentEvent event = PaymentEvent.fromJson(body);

        assertThat(event.getOrderId()).isEqualTo("5e5b1c8a-1e1e-4a4a-9a9a-000000000001");
        assertThat(event.getSessionId()).isEqualTo("cs_test_1");
        assertThat(event.getType()).isEqualTo("checkout.session.completed");
    }

    @Test
    void fromJson_unwrapsSnsEnvelope() throws Exception {
        String message = "{\"eventId\":\"evt_2\",\"type\":\"checkout.session.completed\","
                + "\"orderId\":\"5e5b1c8a-1e1e-4a4a-9a9a-000000000002\",\"sessionId\":\"cs_test_2\"}";
        String envelope = "{\"Type\":\"Notification\",\"MessageId\":\"m1\","
                + "\"TopicArn\":\"arn:aws:sns:us-east-1:123:orders\","
                + "\"Message\":\"" + message.replace("\"", "\\\"") + "\"}";

        PaymentEvent event = PaymentEvent.fromJson(envelope);

        assertThat(event.getOrderId()).isEqualTo("5e5b1c8a-1e1e-4a4a-9a9a-000000000002");
        assertThat(event.getSessionId()).isEqualTo("cs_test_2");
    }
}
