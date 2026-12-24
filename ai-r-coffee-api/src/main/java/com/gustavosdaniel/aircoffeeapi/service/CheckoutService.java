package com.gustavosdaniel.aircoffeeapi.service;

import com.gustavosdaniel.aircoffeeapi.config.StripeConfig;
import com.gustavosdaniel.aircoffeeapi.domain.dto.request.CheckoutRequest;
import com.gustavosdaniel.aircoffeeapi.domain.enums.OrderStatus;
import com.gustavosdaniel.aircoffeeapi.domain.po.Order;
import com.gustavosdaniel.aircoffeeapi.domain.po.OrderItem;
import com.gustavosdaniel.aircoffeeapi.domain.po.Product;
import com.gustavosdaniel.aircoffeeapi.exception.BusinessRuleException;
import com.gustavosdaniel.aircoffeeapi.repository.OrderRepository;
import com.gustavosdaniel.aircoffeeapi.repository.ProductRepository;
import com.stripe.exception.StripeException;
import com.stripe.model.checkout.Session;
import com.stripe.net.RequestOptions;
import com.stripe.param.checkout.SessionCreateParams;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;


@Service
public class CheckoutService {

    @Value("${stripe.frontend-url}")
    private String frontendUrl;

    private final ProductRepository productRepository;
    private final OrderRepository orderRepository;
    private final StripeConfig stripeConfig;

    public CheckoutService(ProductRepository productRepository, OrderRepository orderRepository, StripeConfig stripeConfig) {
        this.productRepository = productRepository;
        this.orderRepository = orderRepository;
        this.stripeConfig = stripeConfig;
    }

    public String createCheckoutSession(CheckoutRequest request, String idempotencyKey) throws StripeException {

        // A chave de idempotência vem do header Idempotency-Key (frontend). Sem ela,
        // geramos uma nova — cada chamada vira um checkout independente, como antes.
        String key = (idempotencyKey == null || idempotencyKey.isBlank())
                ? UUID.randomUUID().toString()
                : idempotencyKey;

        // O orderId é o client_reference_id do Stripe (costura o pedido ao webhook).
        // Quando há chave de idempotência, o id é DERIVADO dela (determinístico): assim
        // um retry com a mesma chave gera o MESMO orderId e o Stripe devolve a mesma
        // sessão em vez de reclamar de parâmetros divergentes. Sem chave, é aleatório.
        UUID orderId = idempotencyKey == null || idempotencyKey.isBlank()
                ? UUID.randomUUID()
                : UUID.nameUUIDFromBytes(idempotencyKey.getBytes(StandardCharsets.UTF_8));

        List<OrderItem> items = new ArrayList<>();
        BigDecimal total = BigDecimal.ZERO;

        SessionCreateParams.Builder paramsBuilder = SessionCreateParams.builder()
                .setMode(SessionCreateParams.Mode.PAYMENT)
                .setClientReferenceId(orderId.toString())
                .setSuccessUrl(frontendUrl + "/checkout/sucesso.html?order_id=" + orderId + "&session_id={CHECKOUT_SESSION_ID}")
                .setCancelUrl(frontendUrl + "/checkout/cancelado.html");

        for (CheckoutRequest.CartItem item : request.items()) {

            Product product = getAndValidateProduct(item);
            total = total.add(product.getPrice().multiply(BigDecimal.valueOf(item.quantity())));
            items.add(new OrderItem(
                    product.getId(),
                    product.getName(),
                    product.getPrice(),
                    item.quantity(),
                    product.getCategoryId()
            ));

            SessionCreateParams.LineItem lineItem = createStripeLineItem(product, item.quantity());
            paramsBuilder.addLineItem(lineItem);
        }

        // Garante a chave do Stripe apenas aqui (primeiro uso real), sem tocar
        // em rede/E/S durante a inicialização do contexto.
        stripeConfig.ensureApiKeyConfigured();

        // Idempotência no Stripe: reenvios com a mesma chave devolvem a MESMA sessão
        // (mesma URL, sem cobrar de novo). O RequestOptions carrega a chave.
        Session session = Session.create(
                paramsBuilder.build(),
                RequestOptions.builder().setIdempotencyKey(key).build()
        );

        // Idempotência no DynamoDB (defesa em profundidade): reserva condicional da
        // chave. Se já existir, outro request com a mesma chave venceu — devolvemos
        // a URL original e NÃO gravamos um segundo pedido.
        Optional<String> existingUrl = orderRepository.reserveIdempotencyKey(
                key, orderId, session.getId(), session.getUrl()
        );
        if (existingUrl.isPresent()) {
            return existingUrl.get();
        }

        // Persiste o pedido como PENDING; o status só avança para PAID no webhook
        // (confirm-order), mantendo a confirmação de pagamento fora do fluxo síncrono.
        Order order = new Order();
        order.setId(orderId);
        order.setCustomerSub(currentJwt().getSubject());
        order.setCustomerEmail(currentJwt().getClaimAsString("email"));
        order.setStatus(OrderStatus.PENDING);
        order.setTotal(total);
        order.setSessionId(session.getId());
        order.setItems(items);
        orderRepository.save(order);

        return session.getUrl();
    }

    private Product getAndValidateProduct(CheckoutRequest.CartItem item) {
        Product product = productRepository.findById(item.productId())
                .orElseThrow(() -> new BusinessRuleException("Produto não encontrado: " + item.productId()));

        if (!product.isActive()) {
            throw new BusinessRuleException("Produto indisponível: " + product.getName());
        }

        if (product.getQuantity() < item.quantity()) {
            throw new BusinessRuleException("Estoque insuficiente para: " + product.getName());
        }

        return product;
    }

    private SessionCreateParams.LineItem createStripeLineItem(Product product, Integer quantity) {
        long unitAmount = product.getPrice()
                .multiply(BigDecimal.valueOf(100))
                .longValueExact();

        return SessionCreateParams.LineItem.builder()
                .setQuantity(quantity.longValue())
                .setPriceData(
                        SessionCreateParams.LineItem.PriceData.builder()
                                .setCurrency("brl")
                                .setUnitAmount(unitAmount)
                                .setProductData(
                                        SessionCreateParams.LineItem.PriceData.ProductData.builder()
                                                .setName(product.getName())
                                                .build()
                                )
                                .build()
                )
                .build();
    }

    private Jwt currentJwt() {
        return (Jwt) SecurityContextHolder.getContext().getAuthentication().getPrincipal();
    }
}
