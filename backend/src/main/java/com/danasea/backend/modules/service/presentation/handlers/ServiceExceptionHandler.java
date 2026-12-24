package com.danasea.backend.modules.service.presentation.handlers;

import com.danasea.backend.modules.service.domain.exceptions.ActiveFlashSaleOptionLockedException;
import com.danasea.backend.modules.service.domain.exceptions.CategoryInactiveException;
import com.danasea.backend.modules.service.domain.exceptions.CategoryNotFoundException;
import com.danasea.backend.modules.service.domain.exceptions.ImageNotFoundException;
import com.danasea.backend.modules.service.domain.exceptions.InvalidDocumentStateException;
import com.danasea.backend.modules.service.domain.exceptions.InvalidFileTypeException;
import com.danasea.backend.modules.service.domain.exceptions.InvalidServiceStateException;
import com.danasea.backend.modules.service.domain.exceptions.MaxImagesExceededException;
import com.danasea.backend.modules.service.domain.exceptions.SafetyDocumentRequiredException;
import com.danasea.backend.modules.service.domain.exceptions.ServiceImagesRequiredException;
import com.danasea.backend.modules.service.domain.exceptions.ServiceNotFoundException;
import com.danasea.backend.modules.service.domain.exceptions.ServiceSlotCreationException;
import com.danasea.backend.modules.service.domain.exceptions.UnauthorizedServiceAccessException;
import com.danasea.backend.modules.service.domain.exceptions.VendorNotApprovedException;
import com.danasea.backend.modules.service.domain.exceptions.WaiverContentRequiredException;
import com.danasea.backend.modules.service.domain.exceptions.WeatherRequirementsMissingException;
import com.danasea.backend.shared.presentation.ErrorResponse;
import com.danasea.backend.shared.presentation.ErrorResponseLocalizationAdvice.AlreadyLocalized;
import com.danasea.backend.shared.presentation.LocalizedExceptionHandlerSupport;
import org.springframework.beans.TypeMismatchException;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

@Order(Ordered.HIGHEST_PRECEDENCE)
@RestControllerAdvice(basePackages = "com.danasea.backend.modules.service")
public class ServiceExceptionHandler extends LocalizedExceptionHandlerSupport {

    @ExceptionHandler(ServiceNotFoundException.class)
    public ResponseEntity<ErrorResponse> handleServiceNotFound(ServiceNotFoundException ex) {
        return ResponseEntity.status(HttpStatus.NOT_FOUND)
                .body(error("SERVICE_NOT_FOUND"));
    }

    @ExceptionHandler(CategoryNotFoundException.class)
    public ResponseEntity<ErrorResponse> handleCategoryNotFound(CategoryNotFoundException ex) {
        return ResponseEntity.status(HttpStatus.NOT_FOUND)
                .body(error("CATEGORY_NOT_FOUND"));
    }

    @ExceptionHandler(CategoryInactiveException.class)
    public ResponseEntity<ErrorResponse> handleCategoryInactive(CategoryInactiveException ex) {
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                .body(error("CATEGORY_INACTIVE"));
    }

    @ExceptionHandler(VendorNotApprovedException.class)
    public ResponseEntity<ErrorResponse> handleVendorNotApproved(VendorNotApprovedException ex) {
        return ResponseEntity.status(HttpStatus.FORBIDDEN)
                .body(error("VENDOR_NOT_APPROVED"));
    }

    @ExceptionHandler(UnauthorizedServiceAccessException.class)
    public ResponseEntity<ErrorResponse> handleUnauthorizedAccess(UnauthorizedServiceAccessException ex) {
        return ResponseEntity.status(HttpStatus.FORBIDDEN)
                .body(error("UNAUTHORIZED_SERVICE_ACCESS"));
    }

    @ExceptionHandler(InvalidServiceStateException.class)
    public ResponseEntity<ErrorResponse> handleInvalidState(InvalidServiceStateException ex) {
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                .body(error("INVALID_SERVICE_STATE"));
    }

    @ExceptionHandler(InvalidDocumentStateException.class)
    public ResponseEntity<ErrorResponse> handleInvalidDocumentState(InvalidDocumentStateException ex) {
        return ResponseEntity.status(HttpStatus.CONFLICT)
                .body(error("INVALID_DOCUMENT_STATE"));
    }

    @ExceptionHandler(ActiveFlashSaleOptionLockedException.class)
    public ResponseEntity<ErrorResponse> handleActiveFlashSaleOptionLocked(ActiveFlashSaleOptionLockedException ex) {
        return ResponseEntity.status(HttpStatus.CONFLICT)
                .body(error("FLASH_SALE_ACTIVE_OPTION_LOCKED"));
    }

    @ExceptionHandler(ServiceImagesRequiredException.class)
    public ResponseEntity<ErrorResponse> handleImagesRequired(ServiceImagesRequiredException ex) {
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                .body(error("SERVICE_IMAGES_REQUIRED"));
    }

    @ExceptionHandler(WeatherRequirementsMissingException.class)
    public ResponseEntity<ErrorResponse> handleWeatherMissing(WeatherRequirementsMissingException ex) {
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                .body(error("WEATHER_REQUIREMENTS_MISSING"));
    }

    @ExceptionHandler(WaiverContentRequiredException.class)
    public ResponseEntity<ErrorResponse> handleWaiverContentRequired(WaiverContentRequiredException ex) {
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                .body(error("WAIVER_CONTENT_REQUIRED"));
    }

    @ExceptionHandler(ImageNotFoundException.class)
    public ResponseEntity<ErrorResponse> handleImageNotFound(ImageNotFoundException ex) {
        return ResponseEntity.status(HttpStatus.NOT_FOUND)
                .body(error("IMAGE_NOT_FOUND"));
    }

    @ExceptionHandler(MaxImagesExceededException.class)
    public ResponseEntity<ErrorResponse> handleMaxImagesExceeded(MaxImagesExceededException ex) {
        return ResponseEntity.status(HttpStatus.UNPROCESSABLE_ENTITY)
                .body(error("MAX_IMAGES_EXCEEDED"));
    }

    @ExceptionHandler(InvalidFileTypeException.class)
    public ResponseEntity<ErrorResponse> handleInvalidFileType(InvalidFileTypeException ex) {
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                .body(error("INVALID_FILE_TYPE"));
    }

    @ExceptionHandler(SafetyDocumentRequiredException.class)
    public ResponseEntity<ErrorResponse> handleSafetyDocumentRequired(SafetyDocumentRequiredException ex) {
        return ResponseEntity.status(HttpStatus.UNPROCESSABLE_ENTITY)
                .body(error("SAFETY_DOCUMENT_REQUIRED"));
    }

    @ExceptionHandler(TypeMismatchException.class)
    public ResponseEntity<ErrorResponse> handleTypeMismatch(TypeMismatchException ex) {
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                .body(error("BAD_REQUEST"));
    }

    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<ErrorResponse> handleIllegalArgument(IllegalArgumentException ex) {
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                .body(error("BAD_REQUEST"));
    }

    @AlreadyLocalized
    @ExceptionHandler(ServiceSlotCreationException.class)
    public ResponseEntity<ErrorResponse> handleSlotCreationError(ServiceSlotCreationException ex) {
        var details = ex.getMessageRef();
        return ResponseEntity.status(ex.isConflict() ? HttpStatus.CONFLICT : HttpStatus.BAD_REQUEST)
                .body(new ErrorResponse(ex.getErrorCode(), message(details.key(), details.args())));
    }
}
