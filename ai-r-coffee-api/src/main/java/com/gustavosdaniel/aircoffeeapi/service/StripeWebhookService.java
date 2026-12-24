package com.gustavosdaniel.aircoffeeapi.service;

import com.gustavosdaniel.aircoffeeapi.config.SecretsProvider;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.stripe.exception.SignatureVerificationException;
import com.stripe.model.Event;
import com.stripe.net.Webhook;
import com.fasterxml.jackson.core.JsonProcessingException;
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

    // Jackson não é exposto como bean no Spring Boot 4; um mapper próprio basta
    // para extrair client_reference_id/id do JSON bruto do evento.
    private static final ObjectMapper MAPPER = new ObjectMapper();

    private final SecretsProvider secretsProvider;
    private final SnsPublisher snsPublisher;

    public StripeWebhookService(SecretsProvider secretsProvider, SnsPublisher snsPublisher) {
        this.secretsProvider = secretsProvider;
        this.snsPublisher = snsPublisher;
    }

    public void handle(String payload, String sigHeader) throws SignatureVerificationException {
        Event event = Webhook.constructEvent(payload, sigHeader, secretsProvider.getStripeWebhookSecret());

        if (!CHECKOUT_SESSION_COMPLETED.equals(event.getType())) {
            // Inclui `checkout.session.expired`, ignorado de propósito: o estoque
            // só é baixado no PAID (confirm-order, TransactWriteItems condicional),
            // então não há reserva em PENDING para desfazer — o pedido permanece
            // PENDING e ficará para o job de reconciliação (fora do escopo aqui).
            log.info("Evento do Stripe ignorado: {}", event.getType());
            return;
        }

        // Lê orderId/sessionId do JSON bruto (getRawJson) em vez de desserializar o
        // objeto tipado. A desserialização tipada (getObject()) depende do evento
        // chegar na MESMA versão de API do SDK (stripe-java); quando o webhook foi
        // criado com uma versão fixa antiga (ex.: 2024-06-20), o Stripe entrega o
        // evento nessa versão, getObject() retorna vazio e o pedido nunca confirma.
        String orderId;
        String sessionId;
        try {
            JsonNode data = MAPPER.readTree(event.getDataObjectDeserializer().getRawJson());
            orderId = data.path("client_reference_id").asText(null);
            sessionId = data.path("id").asText(null);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Falha ao ler o JSON do evento " + event.getId(), e);
        }

        if (orderId == null || orderId.isBlank()) {
            throw new IllegalStateException("client_reference_id ausente no evento " + event.getId());
        }

        snsPublisher.publish(new PaymentConfirmedEvent(event.getId(), event.getType(), orderId, sessionId));
    }

    public record PaymentConfirmedEvent(String eventId, String type, String orderId, String sessionId) {}
}
