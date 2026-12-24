package com.gustavosdaniel.aircoffeeapi.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.gustavosdaniel.aircoffeeapi.exception.SnsPublishException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import software.amazon.awssdk.services.sns.SnsClient;
import software.amazon.awssdk.services.sns.model.PublishRequest;

/**
 * Publica eventos de pagamento no tópico SNS "orders".
 *
 * O tópico vem de {@code ORDERS_TOPIC_ARN} (injetado pelo CDK); sem ele a
 * publicação é um no-op logado — útil para rodar a API localmente sem AWS.
 * Em caso de falha (após os retries do SDK), lança {@link SnsPublishException}
 * para que o webhook responda 5xx e o Stripe reenvie o evento.
 */
@Service
public class SnsPublisher {

    private static final Logger log = LoggerFactory.getLogger(SnsPublisher.class);

    // Jackson não é exposto como bean no Spring Boot 4 (webmvc); um mapper
    // próprio e imutável é o suficiente para serializar os eventos de pedido.
    private static final ObjectMapper MAPPER = new ObjectMapper();

    private final String topicArn;
    private final SnsClient sns;

    public SnsPublisher(
            @Value("${aws.orders-topic-arn}") String topicArn,
            SnsClient sns
    ) {
        this.topicArn = topicArn;
        this.sns = sns;
    }

    public void publish(Object event) {
        if (topicArn == null || topicArn.isBlank()) {
            log.warn("ORDERS_TOPIC_ARN não definido; evento não publicado");
            return;
        }

        try {
            String message = MAPPER.writeValueAsString(event);
            sns.publish(PublishRequest.builder()
                    .topicArn(topicArn)
                    .message(message)
                    .build());
            log.info("Evento publicado no tópico {}", topicArn);
        } catch (Exception e) {
            // Não loga o payload do evento (pode conter dados do pedido): apenas o
            // ARN do tópico e a mensagem de erro. A exceção propaga para o
            // controller responder 5xx e o Stripe reenviar o webhook.
            log.error("Falha ao publicar evento no tópico {}: {}", topicArn, e.getMessage());
            throw new SnsPublishException("Falha ao publicar evento no SNS", e);
        }
    }
}
