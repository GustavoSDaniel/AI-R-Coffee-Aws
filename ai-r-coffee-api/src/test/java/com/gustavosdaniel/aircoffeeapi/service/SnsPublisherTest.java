package com.gustavosdaniel.aircoffeeapi.service;

import com.gustavosdaniel.aircoffeeapi.exception.SnsPublishException;
import org.junit.jupiter.api.Test;
import software.amazon.awssdk.services.sns.SnsClient;
import software.amazon.awssdk.services.sns.model.PublishRequest;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class SnsPublisherTest {

    @Test
    void noTopicArn_isNoOp() {
        SnsPublisher publisher = new SnsPublisher("", mock(SnsClient.class));

        assertThatCode(() -> publisher.publish(new TestEvent("o1")))
                .doesNotThrowAnyException();
    }

    @Test
    void snsFailure_throwsSnsPublishException() {
        SnsClient sns = mock(SnsClient.class);
        when(sns.publish(any(PublishRequest.class)))
                .thenThrow(new RuntimeException("erro de rede"));

        SnsPublisher publisher = new SnsPublisher("arn:aws:sns:us-east-1:123456789012:orders", sns);

        assertThatThrownBy(() -> publisher.publish(new TestEvent("o1")))
                .isInstanceOf(SnsPublishException.class);
    }

    record TestEvent(String orderId) {}
}
