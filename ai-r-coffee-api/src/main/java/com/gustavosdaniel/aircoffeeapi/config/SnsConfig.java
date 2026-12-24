package com.gustavosdaniel.aircoffeeapi.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import software.amazon.awssdk.http.urlconnection.UrlConnectionHttpClient;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.sns.SnsClient;

/**
 * Cliente SNS compartilhado (singleton) usado para publicar eventos no tópico
 * "orders". Reutiliza uma única instância em vez de criar uma por requisição e
 * usa {@link UrlConnectionHttpClient} (leve) para reduzir o tempo de boot.
 */
@Configuration
public class SnsConfig {

    @Value("${aws.region}")
    private String region;

    @Bean
    public SnsClient snsClient() {
        return SnsClient.builder()
                .region(Region.of(region))
                .httpClientBuilder(UrlConnectionHttpClient.builder())
                .build();
    }
}
