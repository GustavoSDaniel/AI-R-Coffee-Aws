package com.gustavosdaniel.aircoffeeapi.repository;

import com.gustavosdaniel.aircoffeeapi.domain.enums.OrderStatus;
import com.gustavosdaniel.aircoffeeapi.domain.po.Order;
import com.gustavosdaniel.aircoffeeapi.domain.po.OrderItem;
import com.gustavosdaniel.aircoffeeapi.domain.po.TableItem;
import org.springframework.stereotype.Repository;
import software.amazon.awssdk.enhanced.dynamodb.DynamoDbIndex;
import software.amazon.awssdk.enhanced.dynamodb.DynamoDbTable;
import software.amazon.awssdk.enhanced.dynamodb.Expression;
import software.amazon.awssdk.enhanced.dynamodb.Key;
import software.amazon.awssdk.enhanced.dynamodb.model.PutItemEnhancedRequest;
import software.amazon.awssdk.enhanced.dynamodb.model.QueryConditional;
import software.amazon.awssdk.enhanced.dynamodb.model.QueryEnhancedRequest;
import software.amazon.awssdk.services.dynamodb.model.ConditionalCheckFailedException;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public class OrderRepository {

    private static final String ITEM_TYPE_ORDER = "ORDER";
    private static final String ITEM_TYPE_ORDER_ITEM = "ORDER_ITEM";
    private static final String GSI1 = "GSI1";

    private final DynamoDbTable<TableItem> table;
    private final DynamoDbIndex<TableItem> gsi1;

    public OrderRepository(DynamoDbTable<TableItem> table) {
        this.table = table;
        this.gsi1 = table.index(GSI1);
    }

    public Order save(Order order) {
        if (order.getId() == null) {
            order.setId(UUID.randomUUID());
        }
        // O CheckoutService define o id antes de salvar (orderId é o
        // client_reference_id do Stripe); createdAt precisa ser garantido à parte.
        if (order.getCreatedAt() == null) {
            order.setCreatedAt(OffsetDateTime.now());
        }
        order.setUpdatedAt(OffsetDateTime.now());

        table.putItem(toOrderItem(order));
        for (OrderItem line : order.getItems()) {
            table.putItem(toOrderLineItem(order.getId(), line));
        }
        return order;
    }

    /**
     * Reserva uma chave de idempotência de checkout com gravação condicional.
     *
     * Grava um item {@code IDEM#<key> / META} (itemType = IDEMPOTENCY) apenas se
     * ele ainda não existir ({@code attribute_not_exists(PK)}). Se a chave já foi
     * usada, devolve a URL da sessão original para que o checkout repetido não
     * crie um segundo pedido nem cobre o cliente duas vezes.
     *
     * @return {@code Optional.empty()} quando a reserva venceu (primeiro uso),
     *         ou a URL da sessão já existente quando a chave é repetida.
     */
    public Optional<String> reserveIdempotencyKey(String key, UUID orderId, String sessionId, String sessionUrl) {
        TableItem pointer = new TableItem();
        pointer.setPk("IDEM#" + key);
        pointer.setSk("META");
        pointer.setItemType("IDEMPOTENCY");
        pointer.setId(orderId.toString());
        pointer.setSessionId(sessionId);
        pointer.setSessionUrl(sessionUrl);
        pointer.setCreatedAt(OffsetDateTime.now().toString());

        try {
            table.putItem(PutItemEnhancedRequest.builder(TableItem.class)
                    .item(pointer)
                    .conditionExpression(Expression.builder()
                            .expression("attribute_not_exists(PK)")
                            .build())
                    .build());
            return Optional.empty();
        } catch (ConditionalCheckFailedException e) {
            TableItem existing = table.getItem(Key.builder()
                    .partitionValue("IDEM#" + key)
                    .sortValue("META")
                    .build());
            return Optional.ofNullable(existing == null ? null : existing.getSessionUrl());
        }
    }

    public Optional<Order> findById(UUID id) {
        List<TableItem> orders = gsi1.query(QueryEnhancedRequest.builder()
                        .queryConditional(QueryConditional.keyEqualTo(Key.builder()
                                .partitionValue("ORDER#" + id)
                                .build()))
                        .build())
                .stream()
                .flatMap(page -> page.items().stream())
                .filter(i -> ITEM_TYPE_ORDER.equals(i.getItemType()))
                .toList();

        if (orders.isEmpty()) {
            return Optional.empty();
        }

        TableItem orderItem = orders.get(0);
        List<OrderItem> lines = findItems(id);

        Order order = toOrder(orderItem);
        order.setItems(lines);
        return Optional.of(order);
    }

    private List<OrderItem> findItems(UUID orderId) {
        return table.query(QueryEnhancedRequest.builder()
                        .queryConditional(QueryConditional.sortBeginsWith(Key.builder()
                                .partitionValue("ORDER#" + orderId)
                                .sortValue("ITEM#")
                                .build()))
                        .build())
                .items().stream()
                .filter(i -> ITEM_TYPE_ORDER_ITEM.equals(i.getItemType()))
                .map(this::toOrderItemLine)
                .toList();
    }

    private TableItem toOrderItem(Order order) {
        TableItem item = new TableItem();
        item.setPk("USER#" + order.getCustomerSub());
        item.setSk("ORDER#" + order.getId());
        item.setGsi1pk("ORDER#" + order.getId());
        item.setGsi1sk("USER#" + order.getCustomerSub());
        item.setItemType(ITEM_TYPE_ORDER);
        item.setId(order.getId().toString());
        item.setSub(order.getCustomerSub());
        item.setEmail(order.getCustomerEmail());
        item.setStatus(order.getStatus().name());
        item.setTotal(order.getTotal());
        item.setSessionId(order.getSessionId());
        item.setCreatedAt(order.getCreatedAt().toString());
        item.setUpdatedAt(order.getUpdatedAt().toString());
        // TTL apenas em PENDING: expira junto com a sessão Stripe (~24h) caso o
        // pagamento nunca seja confirmado. PAID/FAILED/CANCELLED não recebem TTL
        // (removido no confirm-order) — catálogo/estoque nunca têm TTL.
        if (order.getStatus() == OrderStatus.PENDING) {
            item.setTtl(order.getCreatedAt().plusHours(24).toEpochSecond());
        }
        return item;
    }

    private TableItem toOrderLineItem(UUID orderId, OrderItem line) {
        TableItem item = new TableItem();
        item.setPk("ORDER#" + orderId);
        item.setSk("ITEM#" + line.getProductId());
        item.setItemType(ITEM_TYPE_ORDER_ITEM);
        item.setProductId(line.getProductId().toString());
        item.setName(line.getName());
        item.setPrice(line.getPrice());
        item.setQuantity(line.getQuantity());
        item.setCategoryId(line.getCategoryId().toString());
        return item;
    }

    private Order toOrder(TableItem item) {
        Order order = new Order();
        order.setId(UUID.fromString(item.getId()));
        order.setCustomerSub(item.getSub());
        order.setCustomerEmail(item.getEmail());
        order.setStatus(OrderStatus.valueOf(item.getStatus()));
        order.setTotal(item.getTotal());
        order.setSessionId(item.getSessionId());
        order.setCreatedAt(OffsetDateTime.parse(item.getCreatedAt()));
        order.setUpdatedAt(OffsetDateTime.parse(item.getUpdatedAt()));
        return order;
    }

    private OrderItem toOrderItemLine(TableItem item) {
        return new OrderItem(
                UUID.fromString(item.getProductId()),
                item.getName(),
                item.getPrice(),
                item.getQuantity(),
                UUID.fromString(item.getCategoryId())
        );
    }
}
