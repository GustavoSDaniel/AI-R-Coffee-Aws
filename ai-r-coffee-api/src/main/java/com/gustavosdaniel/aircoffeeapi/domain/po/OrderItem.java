package com.gustavosdaniel.aircoffeeapi.domain.po;

import java.math.BigDecimal;
import java.util.UUID;

/**
 * Linha de um pedido, denormalizada na mesma tabela (itemType = ORDER_ITEM).
 *
 * O {@code categoryId} é denormalizado de propósito: o consumidor
 * {@code confirm-order} precisa dele para montar a chave {@code CAT#<id>} e
 * baixar o estoque do produto via {@code TransactWriteItems}.
 *
 * Referência: docs/MIGRATION_PLAN.md §7.1.
 */
public class OrderItem {

    private UUID productId;
    private String name;
    private BigDecimal price;
    private Integer quantity;
    private UUID categoryId;

    public OrderItem() {}

    public OrderItem(UUID productId, String name, BigDecimal price, Integer quantity, UUID categoryId) {
        this.productId = productId;
        this.name = name;
        this.price = price;
        this.quantity = quantity;
        this.categoryId = categoryId;
    }

    public UUID getProductId() {
        return productId;
    }

    public void setProductId(UUID productId) {
        this.productId = productId;
    }

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }

    public BigDecimal getPrice() {
        return price;
    }

    public void setPrice(BigDecimal price) {
        this.price = price;
    }

    public Integer getQuantity() {
        return quantity;
    }

    public void setQuantity(Integer quantity) {
        this.quantity = quantity;
    }

    public UUID getCategoryId() {
        return categoryId;
    }

    public void setCategoryId(UUID categoryId) {
        this.categoryId = categoryId;
    }
}
