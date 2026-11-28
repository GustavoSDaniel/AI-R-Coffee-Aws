package com.gustavosdaniel.aircoffeeapi.service;

import com.gustavosdaniel.aircoffeeapi.domain.dto.response.OrderResponse;
import com.gustavosdaniel.aircoffeeapi.domain.enums.OrderStatus;
import com.gustavosdaniel.aircoffeeapi.domain.po.Order;
import com.gustavosdaniel.aircoffeeapi.domain.po.OrderItem;
import com.gustavosdaniel.aircoffeeapi.exception.OrderNotFoundException;
import com.gustavosdaniel.aircoffeeapi.repository.OrderRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;

import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class OrderServiceTest {

    @Mock
    private OrderRepository orderRepository;

    @InjectMocks
    private OrderService orderService;

    private final UUID orderId = UUID.randomUUID();
    private final UUID productId = UUID.randomUUID();
    private final UUID categoryId = UUID.randomUUID();

    @AfterEach
    void clearSecurityContext() {
        SecurityContextHolder.clearContext();
    }

    private void authenticateAs(String sub) {
        Jwt jwt = Jwt.withTokenValue("token")
                .header("alg", "none")
                .subject(sub)
                .build();
        SecurityContextHolder.getContext()
                .setAuthentication(new TestingAuthenticationToken(jwt, null));
    }

    private Order orderOwnedBy(String sub) {
        Order order = new Order();
        order.setId(orderId);
        order.setCustomerSub(sub);
        order.setCustomerEmail(sub + "@example.com");
        order.setStatus(OrderStatus.PAID);
        order.setTotal(new BigDecimal("49.80"));
        order.setItems(List.of(new OrderItem(productId, "Cappuccino", new BigDecimal("16.50"), 2, categoryId)));
        return order;
    }

    @Test
    void returnsOrderForOwner() {
        authenticateAs("sub-1");
        when(orderRepository.findById(orderId)).thenReturn(Optional.of(orderOwnedBy("sub-1")));

        OrderResponse response = orderService.findByIdForCurrentUser(orderId);

        assertThat(response.id()).isEqualTo(orderId);
        assertThat(response.status()).isEqualTo(OrderStatus.PAID);
        assertThat(response.total()).isEqualByComparingTo("49.80");
        assertThat(response.items()).hasSize(1);
    }

    @Test
    void throwsWhenOrderNotFound() {
        authenticateAs("sub-1");
        when(orderRepository.findById(orderId)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> orderService.findByIdForCurrentUser(orderId))
                .isInstanceOf(OrderNotFoundException.class);
    }

    @Test
    void throwsWhenOrderBelongsToAnotherUser() {
        // Usuário autenticado sub-2, mas o pedido é de sub-1.
        authenticateAs("sub-2");
        when(orderRepository.findById(orderId)).thenReturn(Optional.of(orderOwnedBy("sub-1")));

        assertThatThrownBy(() -> orderService.findByIdForCurrentUser(orderId))
                .isInstanceOf(OrderNotFoundException.class);
    }
}
