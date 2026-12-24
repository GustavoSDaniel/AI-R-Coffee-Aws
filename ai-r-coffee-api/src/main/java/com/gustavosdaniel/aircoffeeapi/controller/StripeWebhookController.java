package com.gustavosdaniel.aircoffeeapi.controller;

import com.gustavosdaniel.aircoffeeapi.controller.openApi.StripeWebhookOpenApi;
import com.gustavosdaniel.aircoffeeapi.exception.SnsPublishException;
import com.gustavosdaniel.aircoffeeapi.service.StripeWebhookService;
import com.stripe.exception.SignatureVerificationException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Endpoint público que recebe os eventos do Stripe.
 *
 * O corpo é lido como String bruta (não desserializado) porque a validação da
 * assinatura exige os bytes exatamente como enviados pelo Stripe.
 */
@RestController
@RequestMapping("/webhook/stripe")
public class StripeWebhookController implements StripeWebhookOpenApi {

    private static final Logger log = LoggerFactory.getLogger(StripeWebhookController.class);

    private final StripeWebhookService webhookService;

    public StripeWebhookController(StripeWebhookService webhookService) {
        this.webhookService = webhookService;
    }

    @PostMapping
    public ResponseEntity<Void> handle(
            @RequestBody String payload,
            @RequestHeader("Stripe-Signature") String sigHeader
    ) {
        // O AWS Lambda Web Adapter já decodifica `isBase64Encoded` antes de
        // entregar a requisição ao Spring: `payload` é o JSON bruto original do
        // Stripe, exatamente como foi assinado — o que Webhook.constructEvent exige.
        try {
            webhookService.handle(payload, sigHeader);
            return ResponseEntity.ok().build();
        } catch (SignatureVerificationException e) {
            log.warn("Assinatura do webhook inválida: {}", e.getMessage());
            return ResponseEntity.status(HttpStatus.BAD_REQUEST).build();
        } catch (SnsPublishException e) {
            // Falha ao publicar no SNS (após os retries do SDK): 5xx para o Stripe
            // reenviar. A mensagem da exceção não carrega o payload do evento.
            log.error("Falha ao processar evento do Stripe: {}", e.getMessage());
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).build();
        }
    }
}
