package com.danasea.backend.modules.flashsale.presentation;

import com.danasea.backend.modules.flashsale.domain.FlashSaleException;
import java.util.Map;
import java.util.LinkedHashMap;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

@Order(Ordered.HIGHEST_PRECEDENCE)
@RestControllerAdvice
public class FlashSaleExceptionHandler {
    @ExceptionHandler(FlashSaleException.class)
    public ResponseEntity<?> business(FlashSaleException e) {
        int status = e.code().endsWith("NOT_FOUND") ? 404
                : ("IDEMPOTENCY_KEY_REUSED".equals(e.code()) || "FLASH_SALE_USER_LIMIT_EXCEEDED".equals(e.code())) ? 409
                : 422;
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("code", e.code());
        body.put("message", e.getMessage());
        if (e.flashSaleId() != null) body.put("flashSaleId", e.flashSaleId());
        if (e.slotId() != null) body.put("slotId", e.slotId());
        return ResponseEntity.status(status).body(body);
    }
}
