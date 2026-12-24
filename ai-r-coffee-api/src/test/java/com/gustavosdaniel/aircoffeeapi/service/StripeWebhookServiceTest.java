package com.gustavosdaniel.aircoffeeapi.service;

import com.gustavosdaniel.aircoffeeapi.config.SecretsProvider;
import com.gustavosdaniel.aircoffeeapi.exception.SnsPublishException;
import com.gustavosdaniel.aircoffeeapi.service.StripeWebhookService.PaymentConfirmedEvent;
import com.stripe.exception.SignatureVerificationException;
import com.stripe.model.Event;
import com.stripe.model.EventDataObjectDeserializer;
import com.stripe.net.Webhook;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.MockedStatic;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.mockStatic;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class StripeWebhookServiceTest {

    @Mock
    private SecretsProvider secretsProvider;

    @Mock
    private SnsPublisher snsPublisher;

    private StripeWebhookService service() {
        return new StripeWebhookService(secretsProvider, snsPublisher);
    }

    @Test
    void publishesPaymentConfirmedForCompletedSession() throws Exception {
        when(secretsProvider.getStripeWebhookSecret()).thenReturn("whsec_test");

        String orderId = UUID.randomUUID().toString();

        EventDataObjectDeserializer deserializer = mock(EventDataObjectDeserializer.class);
        when(deserializer.getRawJson())
                .thenReturn("{\"id\":\"cs_123\",\"client_reference_id\":\"" + orderId + "\"}");

        Event event = mock(Event.class);
        when(event.getId()).thenReturn("evt_123");
        when(event.getType()).thenReturn("checkout.session.completed");
        when(event.getDataObjectDeserializer()).thenReturn(deserializer);

        String payload = "{\"type\":\"checkout.session.completed\"}";
        String sigHeader = "t=...,v1=...";

        try (MockedStatic<Webhook> webhook = mockStatic(Webhook.class)) {
            webhook.when(() -> Webhook.constructEvent(payload, sigHeader, "whsec_test"))
                    .thenReturn(event);

            service().handle(payload, sigHeader);
        }

        verify(snsPublisher).publish(new PaymentConfirmedEvent(
                "evt_123", "checkout.session.completed", orderId, "cs_123"));
    }

    @Test
    void ignoresNonCompletedEvents() throws Exception {
        when(secretsProvider.getStripeWebhookSecret()).thenReturn("whsec_test");

        Event event = mock(Event.class);
        when(event.getType()).thenReturn("payment_intent.created");

        try (MockedStatic<Webhook> webhook = mockStatic(Webhook.class)) {
            webhook.when(() -> Webhook.constructEvent(any(), any(), any()))
                    .thenReturn(event);

            service().handle("{}", "sig");
        }

        verify(snsPublisher, never()).publish(any());
    }

    @Test
    void rethrowsSignatureVerificationException() throws Exception {
        when(secretsProvider.getStripeWebhookSecret()).thenReturn("whsec_test");

        try (MockedStatic<Webhook> webhook = mockStatic(Webhook.class)) {
            webhook.when(() -> Webhook.constructEvent(any(), any(), any()))
                    .thenThrow(new SignatureVerificationException("Assinatura inválida", "sig"));

            assertThatThrownBy(() -> service().handle("{}", "sig"))
                    .isInstanceOf(SignatureVerificationException.class);
        }
    }

    @Test
    void ignoresCompletedEventWithoutClientReferenceId() throws Exception {
        when(secretsProvider.getStripeWebhookSecret()).thenReturn("whsec_test");

        EventDataObjectDeserializer deserializer = mock(EventDataObjectDeserializer.class);
        when(deserializer.getRawJson()).thenReturn("{\"id\":\"cs_123\"}");

        Event event = mock(Event.class);
        when(event.getType()).thenReturn("checkout.session.completed");
        when(event.getDataObjectDeserializer()).thenReturn(deserializer);

        try (MockedStatic<Webhook> webhook = mockStatic(Webhook.class)) {
            webhook.when(() -> Webhook.constructEvent(any(), any(), any()))
                    .thenReturn(event);

            assertThatThrownBy(() -> service().handle("{}", "sig"))
                    .isInstanceOf(IllegalStateException.class)
                    .hasMessageContaining("client_reference_id ausente");
        }

        verify(snsPublisher, never()).publish(any());
    }

    @Test
    void snsPublishFailure_propagatesException() throws Exception {
        when(secretsProvider.getStripeWebhookSecret()).thenReturn("whsec_test");

        String orderId = UUID.randomUUID().toString();

        EventDataObjectDeserializer deserializer = mock(EventDataObjectDeserializer.class);
        when(deserializer.getRawJson())
                .thenReturn("{\"id\":\"cs_123\",\"client_reference_id\":\"" + orderId + "\"}");

        Event event = mock(Event.class);
        when(event.getId()).thenReturn("evt_123");
        when(event.getType()).thenReturn("checkout.session.completed");
        when(event.getDataObjectDeserializer()).thenReturn(deserializer);

        doThrow(new SnsPublishException("Falha no SNS", new RuntimeException("erro")))
                .when(snsPublisher).publish(any());

        try (MockedStatic<Webhook> webhook = mockStatic(Webhook.class)) {
            webhook.when(() -> Webhook.constructEvent(any(), any(), any()))
                    .thenReturn(event);

            assertThatThrownBy(() -> service().handle("{}", "sig"))
                    .isInstanceOf(SnsPublishException.class);
        }
    }
}
