package com.gustavosdaniel.aircoffeeapi.domain.enums;

/**
 * Ciclo de vida de um pedido.
 *
 * Referência: docs/MIGRATION_PLAN.md §7.1.
 *
 * <pre>
 *   PENDING    — sessão de pagamento criada, aguardando confirmação do Stripe
 *   PAID       — webhook {@code checkout.session.completed} processado (estoque baixado)
 *   CANCELLED  — pagamento não concluído / expirado
 *   FAILED     — falha irreversível no processamento pós-pagamento
 * </pre>
 */
public enum OrderStatus {

    PENDING,
    PAID,
    CANCELLED,
    FAILED
}
