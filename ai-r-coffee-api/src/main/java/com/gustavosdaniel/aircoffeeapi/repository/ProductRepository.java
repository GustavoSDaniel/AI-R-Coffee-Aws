package com.gustavosdaniel.aircoffeeapi.repository;

import com.gustavosdaniel.aircoffeeapi.domain.enums.UnitMeasure;
import com.gustavosdaniel.aircoffeeapi.domain.po.Product;
import com.gustavosdaniel.aircoffeeapi.domain.po.TableItem;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Repository;
import software.amazon.awssdk.enhanced.dynamodb.DynamoDbIndex;
import software.amazon.awssdk.enhanced.dynamodb.DynamoDbTable;
import software.amazon.awssdk.enhanced.dynamodb.Key;
import software.amazon.awssdk.enhanced.dynamodb.model.QueryConditional;
import software.amazon.awssdk.enhanced.dynamodb.model.QueryEnhancedRequest;
import software.amazon.awssdk.enhanced.dynamodb.model.ScanEnhancedRequest;

import java.time.OffsetDateTime;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public class ProductRepository {

    private static final String ITEM_TYPE = "PRODUCT";
    private static final String GSI1 = "GSI1";

    private final DynamoDbTable<TableItem> table;
    private final DynamoDbIndex<TableItem> gsi1;

    public ProductRepository(DynamoDbTable<TableItem> table) {
        this.table = table;
        this.gsi1 = table.index(GSI1);
    }

    public boolean existsByNameIgnoreCase(String name) {
        return findAll().stream()
                .anyMatch(p -> p.getName().equalsIgnoreCase(name));
    }

    public Product save(Product product) {
        if (product.getId() == null) {
            product.setId(UUID.randomUUID());
            product.setCreatedAt(OffsetDateTime.now());
        }
        product.setUpdatedAt(OffsetDateTime.now());

        table.putItem(toItem(product));
        return product;
    }

    public Optional<Product> findById(UUID id) {
        List<TableItem> items = gsi1.query(QueryEnhancedRequest.builder()
                        .queryConditional(QueryConditional.keyEqualTo(Key.builder()
                                .partitionValue("PROD#" + id)
                                .build()))
                        .build())
                .stream()
                .flatMap(page -> page.items().stream())
                .toList();

        return items.stream().findFirst().map(this::toProduct);
    }

    public Optional<Product> findByIdAndActiveTrue(UUID id) {
        return findById(id).filter(Product::isActive);
    }

    public Page<Product> searchByNameAll(String name, Pageable pageable) {
        String term = normalize(name);
        List<Product> products = findAll().stream()
                .filter(p -> term.isEmpty() || p.getName().toLowerCase().contains(term))
                .sorted(byName())
                .toList();

        return PageSupport.toPage(products, pageable);
    }

    public List<Product> searchActiveByName(String name) {
        String term = normalize(name);
        return findAll().stream()
                .filter(Product::isActive)
                .filter(p -> term.isEmpty() || p.getName().toLowerCase().contains(term))
                .toList();
    }

    public List<Product> searchInactiveByName(String name) {
        String term = normalize(name);
        return findAll().stream()
                .filter(p -> !p.isActive())
                .filter(p -> term.isEmpty() || p.getName().toLowerCase().contains(term))
                .toList();
    }

    public Page<Product> findAllByCategoryAndActiveTrue(UUID categoryId, Pageable pageable) {
        List<Product> products = table.query(QueryEnhancedRequest.builder()
                        .queryConditional(QueryConditional.sortBeginsWith(Key.builder()
                                .partitionValue("CAT#" + categoryId)
                                .sortValue("PROD#")
                                .build()))
                        .build())
                .items().stream()
                .filter(i -> Boolean.TRUE.equals(i.getActive()))
                .map(this::toProduct)
                .sorted(byName())
                .toList();

        return PageSupport.toPage(products, pageable);
    }

    public Page<Product> findByActiveTrue(Pageable pageable) {
        List<Product> products = findAll().stream()
                .filter(Product::isActive)
                .sorted(byName())
                .toList();

        return PageSupport.toPage(products, pageable);
    }

    private List<Product> findAll() {
        return table.scan(ScanEnhancedRequest.builder().build())
                .items().stream()
                .filter(i -> ITEM_TYPE.equals(i.getItemType()))
                .map(this::toProduct)
                .toList();
    }

    private String normalize(String name) {
        return name == null ? "" : name.trim().toLowerCase();
    }

    private Comparator<Product> byName() {
        return Comparator.comparing(p -> p.getName().toLowerCase());
    }

    private TableItem toItem(Product product) {
        TableItem item = new TableItem();
        item.setPk("CAT#" + product.getCategoryId());
        item.setSk("PROD#" + product.getId());
        item.setGsi1pk("PROD#" + product.getId());
        item.setGsi1sk("CAT#" + product.getCategoryId());
        item.setItemType(ITEM_TYPE);
        item.setId(product.getId().toString());
        item.setName(product.getName());
        item.setDescription(product.getDescription());
        item.setQuantity(product.getQuantity());
        item.setUnitMeasure(product.getUnitMeasure().name());
        item.setPrice(product.getPrice());
        item.setImageUrl(product.getImageUrl());
        item.setCategoryId(product.getCategoryId().toString());
        item.setActive(product.isActive());
        item.setCreatedAt(product.getCreatedAt().toString());
        item.setUpdatedAt(product.getUpdatedAt().toString());
        return item;
    }

    private Product toProduct(TableItem item) {
        Product product = new Product(
                item.getName(),
                item.getDescription(),
                item.getQuantity(),
                UnitMeasure.valueOf(item.getUnitMeasure()),
                item.getPrice(),
                item.getImageUrl(),
                UUID.fromString(item.getCategoryId())
        );
        product.setId(UUID.fromString(item.getId()));
        product.setActive(Boolean.TRUE.equals(item.getActive()));
        product.setCreatedAt(OffsetDateTime.parse(item.getCreatedAt()));
        product.setUpdatedAt(OffsetDateTime.parse(item.getUpdatedAt()));
        return product;
    }
}
