package com.gustavosdaniel.aircoffeeapi.repository;

import com.gustavosdaniel.aircoffeeapi.domain.enums.OrderStatus;
import com.gustavosdaniel.aircoffeeapi.domain.po.Order;
import com.gustavosdaniel.aircoffeeapi.domain.po.OrderItem;
import com.gustavosdaniel.aircoffeeapi.domain.po.TableItem;
import org.springframework.stereotype.Repository;
import software.amazon.awssdk.enhanced.dynamodb.DynamoDbIndex;
import software.amazon.awssdk.enhanced.dynamodb.DynamoDbTable;
import software.amazon.awssdk.enhanced.dynamodb.Key;
import software.amazon.awssdk.enhanced.dynamodb.model.QueryConditional;
import software.amazon.awssdk.enhanced.dynamodb.model.QueryEnhancedRequest;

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
