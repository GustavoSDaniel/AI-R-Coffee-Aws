package com.gustavosdaniel.aircoffeeapi.controller.openApi;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.enums.ParameterIn;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.ExampleObject;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.parameters.RequestBody;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.responses.ApiResponses;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;

@Tag(name = "Stripe Webhook", description = "Endpoint para recebimento de eventos enviados pelo Stripe")
public interface StripeWebhookOpenApi {

    @Operation(
            summary = "Receber evento do Stripe",
            description = "Recebe e processa eventos enviados pelo Stripe. A autenticidade da requisição é validada por meio da assinatura HMAC presente no header 'Stripe-Signature'.",
            method = "POST",
            tags = {"Stripe Webhook"}
    )
    @ApiResponses(value = {
            @ApiResponse(
                    responseCode = "200",
                    description = "Evento recebido e processado com sucesso"
            ),
            @ApiResponse(
                    responseCode = "400",
                    description = "Assinatura inválida ou payload malformado",
                    content = @Content
            ),
            @ApiResponse(
                    responseCode = "500",
                    description = "Erro interno ao processar o evento",
                    content = @Content
            )
    })
    ResponseEntity<Void> handle(
            @RequestBody(
                    description = "Payload bruto do evento enviado pelo Stripe (JSON). Mantido como String para preservar a integridade necessária à verificação da assinatura.",
                    required = true,
                    content = @Content(
                            mediaType = MediaType.APPLICATION_JSON_VALUE,
                            schema = @Schema(type = "string"),
                            examples = @ExampleObject(
                                    name = "Evento checkout.session.completed",
                                    value = """
                    {
                        "id": "evt_1ABCXYZ",
                        "type": "checkout.session.completed",
                        "data": {
                            "object": {
                                "id": "cs_test_a1b2c3",
                                "amount_total": 4990,
                                "currency": "brl",
                                "payment_status": "paid"
                            }
                        }
                    }
                    """
                            )
                    )
            )
            String payload,

            @Parameter(
                    name = "Stripe-Signature",
                    description = "Assinatura HMAC gerada pelo Stripe, usada para validar a autenticidade do payload recebido",
                    in = ParameterIn.HEADER,
                    required = true,
                    example = "t=1704110400,v1=abc123def456,v0=000000000000"
            )
            String sigHeader
    );
}
