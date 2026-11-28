package com.gustavosdaniel.aircoffeeapi.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.sns.SnsClient;
import software.amazon.awssdk.services.sns.model.PublishRequest;

/**
 * Publica eventos de pagamento no tópico SNS "orders".
 *
 * O tópico vem de {@code ORDERS_TOPIC_ARN} (injetado pelo CDK); sem ele a
 * publicação é um no-op logado — útil para rodar a API localmente sem AWS.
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
            @Value("${aws.region}") String region
    ) {
        this.topicArn = topicArn;
        this.sns = SnsClient.builder().region(Region.of(region)).build();
    }

    public void publish(Object event) {
        if (topicArn == null || topicArn.isBlank()) {
            log.warn("ORDERS_TOPIC_ARN não definido; evento não publicado: {}", event);
            return;
        }

        try {
            String message = MAPPER.writeValueAsString(event);
            sns.publish(PublishRequest.builder()
                    .topicArn(topicArn)
                    .message(message)
                    .build());
            log.info("Evento publicado no tópico {}: {}", topicArn, message);
        } catch (Exception e) {
            log.error("Falha ao publicar evento no SNS: {}", e.getMessage(), e);
        }
    }
}
