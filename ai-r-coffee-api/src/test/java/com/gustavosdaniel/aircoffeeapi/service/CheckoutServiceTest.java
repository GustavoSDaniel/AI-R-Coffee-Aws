package com.gustavosdaniel.aircoffeeapi.service;

import com.gustavosdaniel.aircoffeeapi.config.StripeConfig;
import com.gustavosdaniel.aircoffeeapi.domain.dto.request.CheckoutRequest;
import com.gustavosdaniel.aircoffeeapi.domain.enums.OrderStatus;
import com.gustavosdaniel.aircoffeeapi.domain.po.Order;
import com.gustavosdaniel.aircoffeeapi.domain.po.Product;
import com.gustavosdaniel.aircoffeeapi.exception.BusinessRuleException;
import com.gustavosdaniel.aircoffeeapi.repository.OrderRepository;
import com.gustavosdaniel.aircoffeeapi.repository.ProductRepository;
import com.stripe.model.checkout.Session;
import com.stripe.net.RequestOptions;
import com.stripe.param.checkout.SessionCreateParams;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.MockedStatic;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.test.util.ReflectionTestUtils;

import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.mockStatic;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class CheckoutServiceTest {

    @Mock
    private ProductRepository productRepository;

    @Mock
    private OrderRepository orderRepository;

    @Mock
    private StripeConfig stripeConfig;

    private CheckoutService checkoutService;

    private final UUID productId = UUID.randomUUID();
    private final UUID categoryId = UUID.randomUUID();

    @BeforeEach
    void setUp() {
        checkoutService = new CheckoutService(productRepository, orderRepository, stripeConfig);
        ReflectionTestUtils.setField(checkoutService, "frontendUrl", "http://localhost:3000");
    }

    @AfterEach
    void clearSecurityContext() {
        SecurityContextHolder.clearContext();
    }

    private void authenticateAs(String sub) {
        Jwt jwt = Jwt.withTokenValue("token")
                .header("alg", "none")
                .subject(sub)
                .claim("email", sub + "@example.com")
                .build();
        SecurityContextHolder.getContext()
                .setAuthentication(new TestingAuthenticationToken(jwt, null));
    }

    private Product activeProduct() {
        Product product = new Product();
        product.setId(productId);
        product.setName("Cappuccino");
        product.setPrice(new BigDecimal("16.50"));
        product.setQuantity(10);
        product.setCategoryId(categoryId);
        product.setActive(true);
        return product;
    }

    private CheckoutRequest request(int quantity) {
        return new CheckoutRequest(List.of(
                new CheckoutRequest.CartItem(productId, quantity)
        ));
    }

    @Test
    void createsSessionAndPersistsPendingOrder() throws Exception {
        authenticateAs("sub-1");
        when(productRepository.findById(productId)).thenReturn(Optional.of(activeProduct()));
        when(orderRepository.reserveIdempotencyKey(anyString(), any(UUID.class), anyString(), anyString()))
                .thenReturn(Optional.empty());

        Session session = mock(Session.class);
        when(session.getId()).thenReturn("cs_123");
        when(session.getUrl()).thenReturn("https://checkout.stripe.com/pay/cs_123");

        try (MockedStatic<Session> sessionMock = mockStatic(Session.class)) {
            sessionMock.when(() -> Session.create(any(SessionCreateParams.class), any(RequestOptions.class)))
                    .thenReturn(session);

            String url = checkoutService.createCheckoutSession(request(2), null);

            assertThat(url).isEqualTo("https://checkout.stripe.com/pay/cs_123");
        }

        ArgumentCaptor<Order> captor = ArgumentCaptor.forClass(Order.class);
        verify(orderRepository).save(captor.capture());

        Order order = captor.getValue();
        assertThat(order.getStatus()).isEqualTo(OrderStatus.PENDING);
        assertThat(order.getTotal()).isEqualByComparingTo("33.00");
        assertThat(order.getCustomerSub()).isEqualTo("sub-1");
        assertThat(order.getCustomerEmail()).isEqualTo("sub-1@example.com");
        assertThat(order.getSessionId()).isEqualTo("cs_123");
        assertThat(order.getItems()).hasSize(1);
    }

    @Test
    void returnsExistingSessionWhenIdempotencyKeyAlreadyReserved() throws Exception {
        authenticateAs("sub-1");
        when(productRepository.findById(productId)).thenReturn(Optional.of(activeProduct()));
        when(orderRepository.reserveIdempotencyKey(eq("idem-1"), any(UUID.class), anyString(), anyString()))
                .thenReturn(Optional.of("https://checkout.stripe.com/pay/original"));

        Session session = mock(Session.class);
        when(session.getId()).thenReturn("cs_123");
        when(session.getUrl()).thenReturn("https://checkout.stripe.com/pay/cs_123");

        try (MockedStatic<Session> sessionMock = mockStatic(Session.class)) {
            sessionMock.when(() -> Session.create(any(SessionCreateParams.class), any(RequestOptions.class)))
                    .thenReturn(session);

            String url = checkoutService.createCheckoutSession(request(2), "idem-1");

            assertThat(url).isEqualTo("https://checkout.stripe.com/pay/original");
        }

        verify(orderRepository, never()).save(any(Order.class));
    }

    @Test
    void throwsWhenProductNotFound() throws Exception {
        authenticateAs("sub-1");
        when(productRepository.findById(productId)).thenReturn(Optional.empty());

        try (MockedStatic<Session> sessionMock = mockStatic(Session.class)) {
            assertThatThrownBy(() -> checkoutService.createCheckoutSession(request(1), null))
                    .isInstanceOf(BusinessRuleException.class)
                    .hasMessageContaining("Produto não encontrado");
        }
    }

    @Test
    void throwsWhenProductInactive() throws Exception {
        authenticateAs("sub-1");

        Product product = activeProduct();
        product.setActive(false);
        when(productRepository.findById(productId)).thenReturn(Optional.of(product));

        try (MockedStatic<Session> sessionMock = mockStatic(Session.class)) {
            assertThatThrownBy(() -> checkoutService.createCheckoutSession(request(1), null))
                    .isInstanceOf(BusinessRuleException.class)
                    .hasMessageContaining("Produto indisponível");
        }
    }

    @Test
    void throwsWhenInsufficientStock() throws Exception {
        authenticateAs("sub-1");

        Product product = activeProduct();
        product.setQuantity(1);
        when(productRepository.findById(productId)).thenReturn(Optional.of(product));

        try (MockedStatic<Session> sessionMock = mockStatic(Session.class)) {
            assertThatThrownBy(() -> checkoutService.createCheckoutSession(request(2), null))
                    .isInstanceOf(BusinessRuleException.class)
                    .hasMessageContaining("Estoque insuficiente");
        }
    }
}
