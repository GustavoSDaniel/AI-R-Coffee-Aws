package com.gustavosdaniel.aircoffeeapi.repository;

import com.gustavosdaniel.aircoffeeapi.domain.enums.OrderStatus;
import com.gustavosdaniel.aircoffeeapi.domain.po.Order;
import com.gustavosdaniel.aircoffeeapi.domain.po.OrderItem;
import com.gustavosdaniel.aircoffeeapi.domain.po.TableItem;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import software.amazon.awssdk.core.pagination.sync.SdkIterable;
import software.amazon.awssdk.enhanced.dynamodb.DynamoDbIndex;
import software.amazon.awssdk.enhanced.dynamodb.DynamoDbTable;
import software.amazon.awssdk.enhanced.dynamodb.model.Page;
import software.amazon.awssdk.enhanced.dynamodb.model.PageIterable;
import software.amazon.awssdk.enhanced.dynamodb.model.QueryEnhancedRequest;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class OrderRepositoryTest {

    @Mock
    private DynamoDbTable<TableItem> table;

    @Mock
    private DynamoDbIndex<TableItem> gsi1;

    private OrderRepository repository;

    private final UUID orderId = UUID.randomUUID();
    private final UUID productId = UUID.randomUUID();
    private final UUID categoryId = UUID.randomUUID();

    @BeforeEach
    void setUp() {
        when(table.index("GSI1")).thenReturn(gsi1);
        repository = new OrderRepository(table);
    }

    private Order orderWithItems() {
        Order order = new Order();
        order.setId(orderId);
        order.setCustomerSub("sub-1");
        order.setCustomerEmail("sub-1@example.com");
        order.setStatus(OrderStatus.PENDING);
        order.setTotal(new BigDecimal("33.00"));
        order.setSessionId("cs_123");
        order.setItems(List.of(
                new OrderItem(productId, "Cappuccino", new BigDecimal("16.50"), 2, categoryId)
        ));
        return order;
    }

    private TableItem orderItem() {
        TableItem item = new TableItem();
        item.setItemType("ORDER");
        item.setId(orderId.toString());
        item.setSub("sub-1");
        item.setEmail("sub-1@example.com");
        item.setStatus("PENDING");
        item.setTotal(new BigDecimal("33.00"));
        item.setSessionId("cs_123");
        item.setCreatedAt("2026-01-01T00:00:00Z");
        item.setUpdatedAt("2026-01-01T00:00:00Z");
        return item;
    }

    private TableItem orderLineItem() {
        TableItem item = new TableItem();
        item.setItemType("ORDER_ITEM");
        item.setProductId(productId.toString());
        item.setName("Cappuccino");
        item.setPrice(new BigDecimal("16.50"));
        item.setQuantity(2);
        item.setCategoryId(categoryId.toString());
        return item;
    }

    @Test
    void savePersistsOrderAndEachLine() {
        repository.save(orderWithItems());

        ArgumentCaptor<TableItem> captor = ArgumentCaptor.forClass(TableItem.class);
        verify(table, times(2)).putItem(captor.capture());

        List<TableItem> items = captor.getAllValues();
        assertThat(items).hasSize(2);

        TableItem order = items.get(0);
        assertThat(order.getItemType()).isEqualTo("ORDER");
        assertThat(order.getPk()).isEqualTo("USER#sub-1");
        assertThat(order.getSk()).isEqualTo("ORDER#" + orderId);
        assertThat(order.getGsi1pk()).isEqualTo("ORDER#" + orderId);

        TableItem line = items.get(1);
        assertThat(line.getItemType()).isEqualTo("ORDER_ITEM");
        assertThat(line.getPk()).isEqualTo("ORDER#" + orderId);
        assertThat(line.getSk()).isEqualTo("ITEM#" + productId);
        assertThat(line.getQuantity()).isEqualTo(2);
    }

    @Test
    void findByIdReturnsOrderWithLines() {
        PageIterable<TableItem> pageIterable = mock(PageIterable.class);
        Page<TableItem> page = mock(Page.class);
        when(pageIterable.stream()).thenReturn(Stream.of(page));
        when(page.items()).thenReturn(List.of(orderItem()));
        when(gsi1.query(any(QueryEnhancedRequest.class))).thenReturn(pageIterable);

        SdkIterable<TableItem> linesIterable = mock(SdkIterable.class);
        when(linesIterable.stream()).thenReturn(Stream.of(orderLineItem()));
        PageIterable<TableItem> tablePageIterable = mock(PageIterable.class);
        when(tablePageIterable.items()).thenReturn(linesIterable);
        when(table.query(any(QueryEnhancedRequest.class))).thenReturn(tablePageIterable);

        Optional<Order> result = repository.findById(orderId);

        assertThat(result).isPresent();
        Order order = result.get();
        assertThat(order.getId()).isEqualTo(orderId);
        assertThat(order.getCustomerSub()).isEqualTo("sub-1");
        assertThat(order.getCustomerEmail()).isEqualTo("sub-1@example.com");
        assertThat(order.getStatus()).isEqualTo(OrderStatus.PENDING);
        assertThat(order.getTotal()).isEqualByComparingTo("33.00");
        assertThat(order.getSessionId()).isEqualTo("cs_123");
        assertThat(order.getItems()).hasSize(1);

        OrderItem line = order.getItems().get(0);
        assertThat(line.getProductId()).isEqualTo(productId);
        assertThat(line.getName()).isEqualTo("Cappuccino");
        assertThat(line.getPrice()).isEqualByComparingTo("16.50");
        assertThat(line.getQuantity()).isEqualTo(2);
        assertThat(line.getCategoryId()).isEqualTo(categoryId);
    }

    @Test
    void findByIdReturnsEmptyWhenNoOrder() {
        PageIterable<TableItem> pageIterable = mock(PageIterable.class);
        Page<TableItem> page = mock(Page.class);
        when(pageIterable.stream()).thenReturn(Stream.of(page));
        when(page.items()).thenReturn(List.of());
        when(gsi1.query(any(QueryEnhancedRequest.class))).thenReturn(pageIterable);

        Optional<Order> result = repository.findById(orderId);

        assertThat(result).isEmpty();
    }

    @Test
    void savePendingOrderSetsTtlTwentyFourHoursAhead() {
        repository.save(orderWithItems());

        ArgumentCaptor<TableItem> captor = ArgumentCaptor.forClass(TableItem.class);
        verify(table, times(2)).putItem(captor.capture());

        List<TableItem> items = captor.getAllValues();
        TableItem order = items.get(0);
        TableItem line = items.get(1);

        // TTL = createdAt + 24h (expira junto com a sessão Stripe), em epoch segundos.
        long now = OffsetDateTime.now().toEpochSecond();
        long expected = now + 24 * 3600;
        assertThat(order.getTtl()).isNotNull();
        assertThat(order.getTtl()).isBetween(expected - 60, expected + 60);

        // O item de linha (ORDER_ITEM) NUNCA carrega TTL — só o pedido.
        assertThat(line.getTtl()).isNull();
    }

    @Test
    void saveNonPendingOrderDoesNotSetTtl() {
        Order order = orderWithItems();
        order.setStatus(OrderStatus.PAID);

        repository.save(order);

        ArgumentCaptor<TableItem> captor = ArgumentCaptor.forClass(TableItem.class);
        verify(table, times(2)).putItem(captor.capture());

        TableItem persisted = captor.getAllValues().get(0);
        assertThat(persisted.getTtl()).isNull();
    }
}
