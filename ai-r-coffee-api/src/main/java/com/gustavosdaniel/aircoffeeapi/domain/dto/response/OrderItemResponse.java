package com.gustavosdaniel.aircoffeeapi.domain.dto.response;

import java.math.BigDecimal;
import java.util.UUID;

public record OrderItemResponse(
        UUID productId,
        String name,
        BigDecimal price,
        Integer quantity
) {}
