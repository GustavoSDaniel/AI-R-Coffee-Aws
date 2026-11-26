package com.gustavosdaniel.aircoffeeapi.repository;

import com.gustavosdaniel.aircoffeeapi.domain.po.Category;
import com.gustavosdaniel.aircoffeeapi.domain.po.TableItem;
import org.springframework.stereotype.Repository;
import software.amazon.awssdk.enhanced.dynamodb.DynamoDbTable;
import software.amazon.awssdk.enhanced.dynamodb.Key;
import software.amazon.awssdk.enhanced.dynamodb.model.ScanEnhancedRequest;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public class CategoryRepository {

    private static final String ITEM_TYPE = "CATEGORY";
    private static final String SK_META = "META";

    private final DynamoDbTable<TableItem> table;

    public CategoryRepository(DynamoDbTable<TableItem> table) {
        this.table = table;
    }

    public boolean existsByNameIgnoreCase(String name) {
        return findAll().stream()
                .anyMatch(c -> c.getName().equalsIgnoreCase(name));
    }

    public Category save(Category category) {
        if (category.getId() == null) {
            category.setId(UUID.randomUUID());
            category.setCreatedAt(OffsetDateTime.now());
        }
        category.setUpdatedAt(OffsetDateTime.now());

        table.putItem(toItem(category));
        return category;
    }

    public Optional<Category> findById(UUID id) {
        TableItem item = table.getItem(Key.builder()
                .partitionValue("CAT#" + id)
                .sortValue(SK_META)
                .build());

        return Optional.ofNullable(item).map(this::toCategory);
    }

    public List<Category> searchByName(String name) {
        String term = normalize(name);
        return findAll().stream()
                .filter(c -> term.isEmpty() || c.getName().toLowerCase().contains(term))
                .toList();
    }

    public List<Category> searchActiveByName(String name) {
        String term = normalize(name);
        return findAll().stream()
                .filter(Category::isActive)
                .filter(c -> term.isEmpty() || c.getName().toLowerCase().contains(term))
                .toList();
    }

    public List<Category> searchInactiveByName(String name) {
        String term = normalize(name);
        return findAll().stream()
                .filter(c -> !c.isActive())
                .filter(c -> term.isEmpty() || c.getName().toLowerCase().contains(term))
                .toList();
    }

    private List<Category> findAll() {
        return table.scan(ScanEnhancedRequest.builder().build())
                .items().stream()
                .filter(i -> ITEM_TYPE.equals(i.getItemType()))
                .map(this::toCategory)
                .toList();
    }

    private String normalize(String name) {
        return name == null ? "" : name.trim().toLowerCase();
    }

    private TableItem toItem(Category category) {
        TableItem item = new TableItem();
        item.setPk("CAT#" + category.getId());
        item.setSk(SK_META);
        item.setItemType(ITEM_TYPE);
        item.setId(category.getId().toString());
        item.setName(category.getName());
        item.setDescription(category.getDescription());
        item.setActive(category.isActive());
        item.setCreatedAt(category.getCreatedAt().toString());
        item.setUpdatedAt(category.getUpdatedAt().toString());
        return item;
    }

    private Category toCategory(TableItem item) {
        Category category = new Category(item.getName(), item.getDescription());
        category.setId(UUID.fromString(item.getId()));
        category.setActive(Boolean.TRUE.equals(item.getActive()));
        category.setCreatedAt(OffsetDateTime.parse(item.getCreatedAt()));
        category.setUpdatedAt(OffsetDateTime.parse(item.getUpdatedAt()));
        return category;
    }
}
