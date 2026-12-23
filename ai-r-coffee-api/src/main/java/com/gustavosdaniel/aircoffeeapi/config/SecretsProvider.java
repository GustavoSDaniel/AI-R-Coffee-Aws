package com.gustavosdaniel.aircoffeeapi.config;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import software.amazon.awssdk.services.ssm.SsmClient;
import software.amazon.awssdk.services.ssm.model.GetParameterRequest;

/**
 * Resolve os segredos do Stripe.
 *
 * Preferência: variável de ambiente (desenvolvimento local) → SSM Parameter
 * Store SecureString (produção). CloudFormation não permite referência dinâmica
 * {@code {{resolve:ssm-secure:...}}} em variáveis de ambiente de Lambda, então o
 * valor é lido em runtime via SDK — mantendo o custo grátis do Parameter Store
 * (docs/MIGRATION_PLAN.md §4.6).
 *
 * A leitura do SSM é feita sob demanda (e memoizada), não no construtor, para
 * que a inicialização do contexto não bloqueie aguardando rede/credenciais
 * (cold start da Lambda).
 */
@Component
public class SecretsProvider {

    private static final Logger log = LoggerFactory.getLogger(SecretsProvider.class);

    private final SsmClient ssmClient;
    private final String secretKeyEnv;
    private final String webhookSecretEnv;
    private final String secretKeyParam;
    private final String webhookSecretParam;

    private volatile String stripeSecretKey;
    private volatile String stripeWebhookSecret;

    public SecretsProvider(
            SsmClient ssmClient,
            @Value("${stripe.secret-key}") String secretKeyEnv,
            @Value("${stripe.webhook-secret}") String webhookSecretEnv,
            @Value("${stripe.secret-key-param}") String secretKeyParam,
            @Value("${stripe.webhook-secret-param}") String webhookSecretParam
    ) {
        this.ssmClient = ssmClient;
        this.secretKeyEnv = secretKeyEnv;
        this.webhookSecretEnv = webhookSecretEnv;
        this.secretKeyParam = secretKeyParam;
        this.webhookSecretParam = webhookSecretParam;
    }

    public String getStripeSecretKey() {
        String value = stripeSecretKey;
        if (value == null) {
            synchronized (this) {
                if (stripeSecretKey == null) {
                    stripeSecretKey = resolve(secretKeyEnv, secretKeyParam, "STRIPE_SECRET_KEY");
                }
                value = stripeSecretKey;
            }
        }
        return value;
    }

    public String getStripeWebhookSecret() {
        String value = stripeWebhookSecret;
        if (value == null) {
            synchronized (this) {
                if (stripeWebhookSecret == null) {
                    stripeWebhookSecret = resolve(webhookSecretEnv, webhookSecretParam, "STRIPE_WEBHOOK_SECRET");
                }
                value = stripeWebhookSecret;
            }
        }
        return value;
    }

    private String resolve(String envValue, String paramName, String label) {
        if (envValue != null && !envValue.isBlank()) {
            return envValue;
        }
        if (paramName == null || paramName.isBlank()) {
            log.warn("{} ausente: nem variável de ambiente nem SSM param configurados.", label);
            return "";
        }

        try {
            return ssmClient.getParameter(GetParameterRequest.builder()
                            .name(paramName)
                            .withDecryption(true)
                            .build())
                    .parameter()
                    .value();
        } catch (Exception e) {
            log.warn("Falha ao buscar {} no SSM ({}) — verifique se o parâmetro existe e a permissão kms:Decrypt. Erro: {}",
                    label, paramName, e.getMessage());
            return "";
        }
    }
}
