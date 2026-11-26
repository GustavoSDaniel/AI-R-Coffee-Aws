package com.gustavosdaniel.aircoffeeapi.domain.po;

import com.gustavosdaniel.aircoffeeapi.exception.BusinessRuleException;

import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * Atributos comuns a todas as entidades de domínio.
 *
 * Antes (JPA) o ciclo de vida (id/timestamps) era gerido pelo Hibernate via
 * {@code @PrePersist}/{@code @PreUpdate}. Com DynamoDB esse papel passa para a
 * camada de repositório, que define id e timestamps antes de persistir.
 */
public abstract class BaseEntity {

    private UUID id;
    private boolean active = true;
    private OffsetDateTime createdAt;
    private OffsetDateTime updatedAt;

    protected BaseEntity() {}

    public void deactivate(){
        if (!this.active) {

            throw new BusinessRuleException(
                    "Não é possível realizar essa ação pois ele já se encontra desativado");
        }

        this.active = false;
    }

    public void activate(){
        if (this.active){

            throw new BusinessRuleException(
                    "Não é possível realizar essa ação pois ele já se encontra ativado");
        }
        this.active = true;
    }

    public UUID getId() {
        return id;
    }

    public void setId(UUID id) {
        this.id = id;
    }

    public boolean isActive() {
        return active;
    }

    public void setActive(boolean active) {
        this.active = active;
    }

    public OffsetDateTime getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(OffsetDateTime createdAt) {
        this.createdAt = createdAt;
    }

    public OffsetDateTime getUpdatedAt() {
        return updatedAt;
    }

    public void setUpdatedAt(OffsetDateTime updatedAt) {
        this.updatedAt = updatedAt;
    }
}
