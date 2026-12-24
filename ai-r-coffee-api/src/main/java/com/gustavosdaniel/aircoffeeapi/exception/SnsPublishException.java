package com.gustavosdaniel.aircoffeeapi.exception;

/**
 * Indica falha ao publicar um evento no SNS (após os retries do SDK).
 *
 * Propagada até o {@code StripeWebhookController}, que responde 5xx para o
 * Stripe reenviar o webhook — nunca 200, que descartaria o evento.
 */
public class SnsPublishException extends RuntimeException {

    public SnsPublishException(String message, Throwable cause) {
        super(message, cause);
    }
}
