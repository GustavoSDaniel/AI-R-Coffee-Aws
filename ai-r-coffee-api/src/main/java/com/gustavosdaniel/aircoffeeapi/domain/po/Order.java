package com.gustavosdaniel.aircoffeeapi.domain.po;

import com.gustavosdaniel.aircoffeeapi.domain.enums.OrderStatus;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;

/**
 * Pedido de compra (itemType = ORDER).
 *
 * Mapeamento single-table (docs/MIGRATION_PLAN.md §7.1):
 * <pre>
 *   PK     = USER#&lt;sub&gt;     (dono do pedido)
 *   SK     = ORDER#&lt;id&gt;
 *   GSI1PK = ORDER#&lt;id&gt;      GSI1SK = USER#&lt;sub&gt;
 * </pre>
 */
public class Order extends BaseEntity {

    private String customerSub;
    private String customerEmail;
    private OrderStatus status;
    private BigDecimal total;
    private String sessionId;
    private List<OrderItem> items = new ArrayList<>();

    public Order() {}

    public String getCustomerSub() {
        return customerSub;
    }

    public void setCustomerSub(String customerSub) {
        this.customerSub = customerSub;
    }

    public String getCustomerEmail() {
        return customerEmail;
    }

    public void setCustomerEmail(String customerEmail) {
        this.customerEmail = customerEmail;
    }

    public OrderStatus getStatus() {
        return status;
    }

    public void setStatus(OrderStatus status) {
        this.status = status;
    }

    public BigDecimal getTotal() {
        return total;
    }

    public void setTotal(BigDecimal total) {
        this.total = total;
    }

    public String getSessionId() {
        return sessionId;
    }

    public void setSessionId(String sessionId) {
        this.sessionId = sessionId;
    }

    public List<OrderItem> getItems() {
        return items;
    }

    public void setItems(List<OrderItem> items) {
        this.items = items;
    }
}
