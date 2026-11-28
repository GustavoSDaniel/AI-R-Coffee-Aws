package com.gustavosdaniel.aircoffeeapi.service;

import com.gustavosdaniel.aircoffeeapi.domain.dto.response.OrderItemResponse;
import com.gustavosdaniel.aircoffeeapi.domain.dto.response.OrderResponse;
import com.gustavosdaniel.aircoffeeapi.domain.po.Order;
import com.gustavosdaniel.aircoffeeapi.exception.OrderNotFoundException;
import com.gustavosdaniel.aircoffeeapi.repository.OrderRepository;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Service;

import java.util.UUID;

@Service
public class OrderService {

    private final OrderRepository orderRepository;

    public OrderService(OrderRepository orderRepository) {
        this.orderRepository = orderRepository;
    }

    public OrderResponse findByIdForCurrentUser(UUID orderId) {
        Order order = orderRepository.findById(orderId)
                .orElseThrow(OrderNotFoundException::new);

        // Só o dono (sub do Cognito) enxerga o pedido.
        if (!order.getCustomerSub().equals(currentJwt().getSubject())) {
            throw new OrderNotFoundException();
        }

        return toResponse(order);
    }

    private OrderResponse toResponse(Order order) {
        return new OrderResponse(
                order.getId(),
                order.getStatus(),
                order.getTotal(),
                order.getItems().stream()
                        .map(item -> new OrderItemResponse(
                                item.getProductId(),
                                item.getName(),
                                item.getPrice(),
                                item.getQuantity()
                        ))
                        .toList()
        );
    }

    private Jwt currentJwt() {
        return (Jwt) SecurityContextHolder.getContext().getAuthentication().getPrincipal();
    }
}
