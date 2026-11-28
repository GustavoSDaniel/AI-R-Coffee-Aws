package com.gustavosdaniel.aircoffeeapi.controller.openApi;


import com.gustavosdaniel.aircoffeeapi.domain.dto.response.OrderResponse;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.enums.ParameterIn;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.ExampleObject;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.responses.ApiResponses;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PathVariable;

import java.util.UUID;

@Tag(name = "Orders", description = "Endpoints para gerenciamento de pedidos")
public interface OrderOpenApi {

    @Operation(
            summary = "Buscar pedido por ID",
            description = "Retorna os detalhes de um pedido pertencente ao usuário autenticado. Pedidos de outros usuários retornam 404 para evitar vazamento de informação.",
            method = "GET",
            tags = {"Orders"}
    )
    @SecurityRequirement(name = "bearerAuth")
    @ApiResponses(value = {
            @ApiResponse(
                    responseCode = "200",
                    description = "Pedido encontrado e retornado com sucesso",
                    content = @Content(
                            mediaType = MediaType.APPLICATION_JSON_VALUE,
                            schema = @Schema(implementation = OrderResponse.class),
                            examples = @ExampleObject(
                                    name = "Pedido encontrado",
                                    value = """
                    {
                        "id": "123e4567-e89b-12d3-a456-426614174000",
                        "status": "CONFIRMED",
                        "totalAmount": 49.90,
                        "createdAt": "2024-01-01T12:00:00Z",
                        "items": [
                            {
                                "productId": "123e4567-e89b-12d3-a456-426614174010",
                                "productName": "Café Expresso",
                                "quantity": 2,
                                "unitPrice": 12.50,
                                "subtotal": 25.00
                            },
                            {
                                "productId": "123e4567-e89b-12d3-a456-426614174011",
                                "productName": "Pão de Queijo",
                                "quantity": 3,
                                "unitPrice": 8.30,
                                "subtotal": 24.90
                            }
                        ]
                    }
                    """
                            )
                    )
            ),
            @ApiResponse(
                    responseCode = "400",
                    description = "ID inválido (formato UUID incorreto)",
                    content = @Content(mediaType = MediaType.APPLICATION_JSON_VALUE)
            ),
            @ApiResponse(
                    responseCode = "401",
                    description = "Não autenticado - token ausente ou inválido",
                    content = @Content
            ),
            @ApiResponse(
                    responseCode = "403",
                    description = "Acesso negado - permissões insuficientes",
                    content = @Content
            ),
            @ApiResponse(
                    responseCode = "404",
                    description = "Pedido não encontrado para o ID fornecido ou não pertence ao usuário autenticado",
                    content = @Content(
                            mediaType = MediaType.APPLICATION_JSON_VALUE,
                            examples = @ExampleObject(
                                    value = """
                    {
                        "timestamp": "2024-01-01T12:00:00Z",
                        "status": 404,
                        "error": "Not Found",
                        "message": "Pedido com ID 123e4567-e89b-12d3-a456-426614174000 não encontrado",
                        "path": "/api/v1/orders/123e4567-e89b-12d3-a456-426614174000"
                    }
                    """
                            )
                    )
            ),
            @ApiResponse(
                    responseCode = "500",
                    description = "Erro interno do servidor",
                    content = @Content
            )
    })
    ResponseEntity<OrderResponse> findById(
            @Parameter(
                    name = "orderId",
                    description = "UUID do pedido a ser buscado",
                    in = ParameterIn.PATH,
                    required = true,
                    example = "123e4567-e89b-12d3-a456-426614174000"
            )
            @PathVariable UUID orderId
    );
}
