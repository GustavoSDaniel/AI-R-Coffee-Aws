package com.gustavosdaniel.aircoffeeapi.controller;

import com.gustavosdaniel.aircoffeeapi.controller.openApi.ProductOpenApi;
import com.gustavosdaniel.aircoffeeapi.domain.dto.request.ProductRequest;
import com.gustavosdaniel.aircoffeeapi.domain.dto.response.ProductResponse;
import com.gustavosdaniel.aircoffeeapi.domain.dto.response.ProductSummary;
import com.gustavosdaniel.aircoffeeapi.service.ProductService;
import jakarta.validation.Valid;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.servlet.support.ServletUriComponentsBuilder;

import java.net.URI;
import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/products")
public class ProductController implements ProductOpenApi {

    private final ProductService productService;

    public ProductController(ProductService productService) {
        this.productService = productService;
    }

    @PostMapping("/{categoryId}")
    public ResponseEntity<ProductResponse> createProduct(
            @Valid @RequestBody ProductRequest request, @PathVariable UUID categoryId
            ){

        ProductResponse response = productService.createProduct(request, categoryId);

        URI uri = ServletUriComponentsBuilder.fromCurrentRequest()
                .path("/{id}")
                .buildAndExpand(response.id())
                .toUri();

        return ResponseEntity.created(uri).body(response);

    }

    @GetMapping("/{id}")
    public ResponseEntity<ProductResponse> findProductById(@PathVariable UUID id){

        ProductResponse response = productService.findProductById(id);

        return ResponseEntity.ok(response);
    }

    @GetMapping("/all")
    public ResponseEntity<Page<ProductResponse>> allProducts(
            @RequestParam(required = false) String name,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size
    ){
        Page<ProductResponse> responses = productService.allProducts(name, PageRequest.of(page, size));

        return ResponseEntity.ok(responses);
    }

    @GetMapping("/active")
    public ResponseEntity<Page<ProductResponse>> allProductsActive(
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size
    ){
        Page<ProductResponse> responses = productService.allProductsActive(PageRequest.of(page, size));

        return ResponseEntity.ok(responses);
    }

    @GetMapping("/search")
    public ResponseEntity<List<ProductSummary>> allProductsActiveSummary(
            @RequestParam(required = false) String name
    ){
        List<ProductSummary> responses = productService.searchProductActive(name);

        return ResponseEntity.ok(responses);
    }

    @GetMapping("/inactive")
    public ResponseEntity<List<ProductSummary>> allProductsInactive(
            @RequestParam(required = false) String name
    ){
        List<ProductSummary> responses = productService.findProductsInactive(name);

        return ResponseEntity.ok(responses);
    }

    @GetMapping("/{categoryId}/category-product")
    public ResponseEntity<Page<ProductResponse>> productsByCategory(
            @PathVariable UUID categoryId,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size
    ){
        Page<ProductResponse> responses = productService
                .productsByCategory(PageRequest.of(page, size), categoryId);

        return ResponseEntity.ok(responses);
    }

    @PatchMapping("/{id}/activate")
    public ResponseEntity<Void> activateProduct(@PathVariable UUID id){

        productService.activateProduct(id);

        return ResponseEntity.noContent().build();
    }

    @PatchMapping("/{id}/disable")
    public ResponseEntity<Void> disableProduct(@PathVariable UUID id){

        productService.disableProduct(id);

        return ResponseEntity.noContent().build();
    }
}
