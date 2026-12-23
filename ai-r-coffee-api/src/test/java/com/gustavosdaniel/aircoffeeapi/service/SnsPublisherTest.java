package com.gustavosdaniel.aircoffeeapi.service;

import org.junit.jupiter.api.Test;
import software.amazon.awssdk.services.sns.SnsClient;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.mockito.Mockito.mock;

class SnsPublisherTest {

    @Test
    void noTopicArn_isNoOp() {
        SnsPublisher publisher = new SnsPublisher("", mock(SnsClient.class));

        assertThatCode(() -> publisher.publish(new TestEvent("o1")))
                .doesNotThrowAnyException();
    }

    record TestEvent(String orderId) {}
}
