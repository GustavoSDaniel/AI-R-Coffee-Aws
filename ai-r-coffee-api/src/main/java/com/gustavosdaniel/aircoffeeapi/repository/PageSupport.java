package com.gustavosdaniel.aircoffeeapi.repository;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;

import java.util.List;

/**
 * Constrói uma {@link Page} a partir de uma lista já ordenada, aplicando
 * manualmente a paginação — DynamoDB não tem suporte nativo a offset/limit.
 */
public final class PageSupport {

    private PageSupport() {}

    public static <T> Page<T> toPage(List<T> items, Pageable pageable) {
        int size = pageable.isPaged() ? pageable.getPageSize() : items.size();
        int page = pageable.isPaged() ? pageable.getPageNumber() : 0;

        if (size <= 0) {
            size = items.isEmpty() ? 1 : items.size();
        }

        int from = Math.min(page * size, items.size());
        int to = Math.min(from + size, items.size());

        return new PageImpl<>(items.subList(from, to), pageable, items.size());
    }
}
