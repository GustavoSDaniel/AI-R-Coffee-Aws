package com.gustavosdaniel.aircoffeeapi.controller;

import com.gustavosdaniel.aircoffeeapi.exception.SnsPublishException;
import com.gustavosdaniel.aircoffeeapi.service.StripeWebhookService;
import com.stripe.exception.SignatureVerificationException;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

class StripeWebhookControllerTest {

    private final StripeWebhookService service = mock(StripeWebhookService.class);
    private final StripeWebhookController controller = new StripeWebhookController(service);

    @Test
    void invalidSignature_returns400() throws Exception {
        doThrow(new SignatureVerificationException("Assinatura inválida", "sig"))
                .when(service).handle("{}", "sig");

        ResponseEntity<Void> response = controller.handle("{}", "sig");

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
    }

    @Test
    void snsPublishFailure_returns5xx() throws Exception {
        doThrow(new SnsPublishException("Falha no SNS", new RuntimeException("erro")))
                .when(service).handle("{}", "sig");

        ResponseEntity<Void> response = controller.handle("{}", "sig");

        // Nunca 200: responde 5xx para o Stripe reenviar o webhook.
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.INTERNAL_SERVER_ERROR);
    }

    @Test
    void success_returns200() throws Exception {
        ResponseEntity<Void> response = controller.handle("{}", "sig");

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        verify(service).handle("{}", "sig");
    }
}
