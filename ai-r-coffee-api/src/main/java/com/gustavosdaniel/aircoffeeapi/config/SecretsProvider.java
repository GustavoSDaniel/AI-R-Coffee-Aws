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
 */
@Component
public class SecretsProvider {

    private static final Logger log = LoggerFactory.getLogger(SecretsProvider.class);

    private final String stripeSecretKey;
    private final String stripeWebhookSecret;

    public SecretsProvider(
            SsmClient ssmClient,
            @Value("${stripe.secret-key}") String secretKeyEnv,
            @Value("${stripe.webhook-secret}") String webhookSecretEnv,
            @Value("${stripe.secret-key-param}") String secretKeyParam,
            @Value("${stripe.webhook-secret-param}") String webhookSecretParam
    ) {
        this.stripeSecretKey = resolve(ssmClient, secretKeyEnv, secretKeyParam, "STRIPE_SECRET_KEY");
        this.stripeWebhookSecret = resolve(ssmClient, webhookSecretEnv, webhookSecretParam, "STRIPE_WEBHOOK_SECRET");
    }

    public String getStripeSecretKey() {
        return stripeSecretKey;
    }

    public String getStripeWebhookSecret() {
        return stripeWebhookSecret;
    }

    private static String resolve(SsmClient ssmClient, String envValue, String paramName, String label) {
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
