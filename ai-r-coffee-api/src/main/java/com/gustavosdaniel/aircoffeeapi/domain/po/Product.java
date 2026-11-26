package com.gustavosdaniel.aircoffeeapi.domain.po;

import com.gustavosdaniel.aircoffeeapi.domain.enums.UnitMeasure;

import java.math.BigDecimal;
import java.util.UUID;

public class Product extends BaseEntity {

    public Product(){}

    public Product(String name, String description, Integer quantity, UnitMeasure unitMeasure,
                   BigDecimal price, String imageUrl, UUID categoryId) {
        this.name = name;
        this.description = description;
        this.quantity = quantity;
        this.unitMeasure = unitMeasure;
        this.price = price;
        this.imageUrl = imageUrl;
        this.categoryId = categoryId;
    }

    private String name;
    private String description;
    private Integer quantity;
    private UnitMeasure unitMeasure;
    private BigDecimal price;
    private String imageUrl;
    private UUID categoryId;

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }

    public String getDescription() {
        return description;
    }

    public void setDescription(String description) {
        this.description = description;
    }

    public Integer getQuantity() {
        return quantity;
    }

    public void setQuantity(Integer quantity) {
        this.quantity = quantity;
    }

    public UnitMeasure getUnitMeasure() {
        return unitMeasure;
    }

    public void setUnitMeasure(UnitMeasure unitMeasure) {
        this.unitMeasure = unitMeasure;
    }

    public BigDecimal getPrice() {
        return price;
    }

    public void setPrice(BigDecimal price) {
        this.price = price;
    }

    public String getImageUrl() {
        return imageUrl;
    }

    public void setImageUrl(String imageUrl) {
        this.imageUrl = imageUrl;
    }

    public UUID getCategoryId() {
        return categoryId;
    }

    public void setCategoryId(UUID categoryId) {
        this.categoryId = categoryId;
    }
}
