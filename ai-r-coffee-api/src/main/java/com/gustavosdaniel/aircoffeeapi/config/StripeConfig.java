package com.gustavosdaniel.aircoffeeapi.config;

import com.stripe.Stripe;
import jakarta.annotation.PostConstruct;
import org.springframework.stereotype.Component;

@Component
public class StripeConfig {

    private final SecretsProvider secretsProvider;

    public StripeConfig(SecretsProvider secretsProvider) {
        this.secretsProvider = secretsProvider;
    }

    @PostConstruct
    public void init(){

        Stripe.apiKey = secretsProvider.getStripeSecretKey();
    }
}
