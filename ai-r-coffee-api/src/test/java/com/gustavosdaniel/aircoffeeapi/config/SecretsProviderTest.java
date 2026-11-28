package com.gustavosdaniel.aircoffeeapi.config;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import software.amazon.awssdk.services.ssm.SsmClient;
import software.amazon.awssdk.services.ssm.model.GetParameterRequest;
import software.amazon.awssdk.services.ssm.model.GetParameterResponse;
import software.amazon.awssdk.services.ssm.model.Parameter;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class SecretsProviderTest {

    @Mock
    private SsmClient ssmClient;

    @Test
    void prefersEnvironmentVariables() {
        SecretsProvider provider = new SecretsProvider(
                ssmClient, "sk_env", "wh_env", "/stripe/secret-key", "/stripe/webhook-secret");

        assertThat(provider.getStripeSecretKey()).isEqualTo("sk_env");
        assertThat(provider.getStripeWebhookSecret()).isEqualTo("wh_env");

        verifyNoInteractions(ssmClient);
    }

    @Test
    void fallsBackToSsmWhenEnvBlank() {
        when(ssmClient.getParameter(any(GetParameterRequest.class)))
                .thenReturn(GetParameterResponse.builder()
                        .parameter(Parameter.builder().value("sk_from_ssm").build())
                        .build());

        SecretsProvider provider = new SecretsProvider(
                ssmClient, " ", " ", "/stripe/secret-key", "/stripe/webhook-secret");

        assertThat(provider.getStripeSecretKey()).isEqualTo("sk_from_ssm");
        assertThat(provider.getStripeWebhookSecret()).isEqualTo("sk_from_ssm");
    }

    @Test
    void returnsEmptyWhenNoSourceConfigured() {
        SecretsProvider provider = new SecretsProvider(
                ssmClient, null, null, null, null);

        assertThat(provider.getStripeSecretKey()).isEmpty();
        assertThat(provider.getStripeWebhookSecret()).isEmpty();

        verify(ssmClient, never()).getParameter(any(GetParameterRequest.class));
    }

    @Test
    void returnsEmptyWhenSsmThrows() {
        when(ssmClient.getParameter(any(GetParameterRequest.class)))
                .thenThrow(new RuntimeException("acesso negado"));

        SecretsProvider provider = new SecretsProvider(
                ssmClient, null, null, "/stripe/secret-key", "/stripe/webhook-secret");

        assertThat(provider.getStripeSecretKey()).isEmpty();
    }
}
