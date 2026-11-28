package com.gustavosdaniel.aircoffeeapi.domain.dto.response;

import com.gustavosdaniel.aircoffeeapi.domain.enums.OrderStatus;

import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;

public record OrderResponse(
        UUID id,
        OrderStatus status,
        BigDecimal total,
        List<OrderItemResponse> items
) {}
