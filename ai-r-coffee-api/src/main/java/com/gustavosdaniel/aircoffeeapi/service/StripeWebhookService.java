package com.gustavosdaniel.aircoffeeapi.service;

import com.gustavosdaniel.aircoffeeapi.config.SecretsProvider;
import com.stripe.exception.SignatureVerificationException;
import com.stripe.model.Event;
import com.stripe.model.checkout.Session;
import com.stripe.net.Webhook;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * Processa o webhook do Stripe.
 *
 * A assinatura é validada com o corpo bruto exatamente como chegou
 * (docs/MIGRATION_PLAN.md §8.5): o evento {@code checkout.session.completed} é
 * então publicado no tópico SNS "orders", de onde os consumidores confirmam o
 * pedido e disparam o e-mail.
 */
@Service
public class StripeWebhookService {

    private static final Logger log = LoggerFactory.getLogger(StripeWebhookService.class);

    private static final String CHECKOUT_SESSION_COMPLETED = "checkout.session.completed";

    private final SecretsProvider secretsProvider;
    private final SnsPublisher snsPublisher;

    public StripeWebhookService(SecretsProvider secretsProvider, SnsPublisher snsPublisher) {
        this.secretsProvider = secretsProvider;
        this.snsPublisher = snsPublisher;
    }

    public void handle(String payload, String sigHeader) throws SignatureVerificationException {
        Event event = Webhook.constructEvent(payload, sigHeader, secretsProvider.getStripeWebhookSecret());

        if (!CHECKOUT_SESSION_COMPLETED.equals(event.getType())) {
            log.info("Evento do Stripe ignorado: {}", event.getType());
            return;
        }

        Session session = (Session) event.getDataObjectDeserializer()
                .getObject()
                .orElseThrow(() -> new IllegalStateException("Sessão ausente no evento " + event.getId()));

        String orderId = session.getClientReferenceId();
        if (orderId == null || orderId.isBlank()) {
            throw new IllegalStateException("client_reference_id ausente na sessão " + session.getId());
        }

        snsPublisher.publish(new PaymentConfirmedEvent(event.getId(), event.getType(), orderId, session.getId()));
    }

    public record PaymentConfirmedEvent(String eventId, String type, String orderId, String sessionId) {}
}
