package com.gustavosdaniel.aircoffeeapi.repository;

import com.gustavosdaniel.aircoffeeapi.domain.enums.UserRole;
import com.gustavosdaniel.aircoffeeapi.domain.po.TableItem;
import com.gustavosdaniel.aircoffeeapi.domain.po.User;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Repository;
import software.amazon.awssdk.enhanced.dynamodb.DynamoDbTable;
import software.amazon.awssdk.enhanced.dynamodb.Key;
import software.amazon.awssdk.enhanced.dynamodb.model.ScanEnhancedRequest;

import java.time.OffsetDateTime;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public class UserRepository {

    private static final String ITEM_TYPE = "USER";
    private static final String SK_META = "META";

    private final DynamoDbTable<TableItem> table;

    public UserRepository(DynamoDbTable<TableItem> table) {
        this.table = table;
    }

    public Optional<User> findByKeycloakId(String keycloakId) {
        TableItem item = table.getItem(Key.builder()
                .partitionValue("USER#" + keycloakId)
                .sortValue(SK_META)
                .build());

        return Optional.ofNullable(item).map(this::toUser);
    }

    public User save(User user) {
        if (user.getId() == null) {
            user.setId(UUID.randomUUID());
            user.setCreatedAt(OffsetDateTime.now());
        }
        user.setUpdatedAt(OffsetDateTime.now());

        table.putItem(toItem(user));
        return user;
    }

    public Optional<User> findById(UUID id) {
        return findAll().stream()
                .filter(u -> id.equals(u.getId()))
                .findFirst();
    }

    public Optional<User> findByEmailIgnoreCase(String email) {
        return findAll().stream()
                .filter(u -> u.getEmail().equalsIgnoreCase(email))
                .findFirst();
    }

    public Page<User> searchByName(String name, Pageable pageable) {
        String term = name == null ? "" : name.trim().toLowerCase();

        List<User> users = findAll().stream()
                .filter(u -> term.isEmpty() || u.getUserName().toLowerCase().contains(term))
                .sorted(Comparator.comparing(u -> u.getUserName().toLowerCase()))
                .toList();

        return PageSupport.toPage(users, pageable);
    }

    private List<User> findAll() {
        return table.scan(ScanEnhancedRequest.builder().build())
                .items().stream()
                .filter(i -> ITEM_TYPE.equals(i.getItemType()))
                .map(this::toUser)
                .toList();
    }

    private TableItem toItem(User user) {
        TableItem item = new TableItem();
        item.setPk("USER#" + user.getKeycloakId());
        item.setSk(SK_META);
        item.setGsi1pk("EMAIL#" + user.getEmail().toLowerCase());
        item.setGsi1sk("USER#" + user.getKeycloakId());
        item.setItemType(ITEM_TYPE);
        item.setId(user.getId().toString());
        item.setEmail(user.getEmail());
        item.setUserName(user.getUserName());
        item.setRole(user.getRole().name());
        item.setSub(user.getKeycloakId());
        item.setActive(user.isActive());
        item.setCreatedAt(user.getCreatedAt().toString());
        item.setUpdatedAt(user.getUpdatedAt().toString());
        return item;
    }

    private User toUser(TableItem item) {
        User user = new User(
                item.getSub(),
                item.getEmail(),
                item.getUserName(),
                UserRole.valueOf(item.getRole())
        );
        user.setId(UUID.fromString(item.getId()));
        user.setActive(Boolean.TRUE.equals(item.getActive()));
        user.setCreatedAt(OffsetDateTime.parse(item.getCreatedAt()));
        user.setUpdatedAt(OffsetDateTime.parse(item.getUpdatedAt()));
        return user;
    }
}
