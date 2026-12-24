package com.gustavosdaniel.aircoffeeapi.config;

import com.stripe.Stripe;
import org.springframework.stereotype.Component;

/**
 * Configura a chave estática do Stripe sob demanda, no primeiro uso real do
 * SDK (checkout). Antes era um {@code @PostConstruct}; com lazy-initialization
 * ativo, e sem nenhum bean dependente injetando esta classe, o {@code @PostConstruct}
 * nunca rodaria — e, mesmo rodando, dispararia a leitura do SSM na inicialização.
 */
@Component
public class StripeConfig {

    private final SecretsProvider secretsProvider;

    private volatile boolean apiKeyConfigured = false;

    public StripeConfig(SecretsProvider secretsProvider) {
        this.secretsProvider = secretsProvider;
    }

    /**
     * Idempotente e thread-safe: garante que {@code Stripe.apiKey} esteja definida
     * sem bloquear o cold start.
     */
    public void ensureApiKeyConfigured() {
        if (apiKeyConfigured) {
            return;
        }
        synchronized (this) {
            if (!apiKeyConfigured) {
                Stripe.apiKey = secretsProvider.getStripeSecretKey();
                apiKeyConfigured = true;
            }
        }
    }
}
