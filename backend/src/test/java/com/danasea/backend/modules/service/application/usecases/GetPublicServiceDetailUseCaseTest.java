package com.danasea.backend.modules.service.application.usecases;

import com.danasea.backend.modules.service.application.dtos.ServiceDetailResult;
import com.danasea.backend.modules.service.domain.exceptions.ServiceNotFoundException;
import com.danasea.backend.modules.service.domain.models.Category;
import com.danasea.backend.modules.service.domain.models.OptionStatus;
import com.danasea.backend.modules.service.domain.models.Service;
import com.danasea.backend.modules.service.domain.models.ServiceImage;
import com.danasea.backend.modules.service.domain.models.ServiceStatus;
import com.danasea.backend.modules.service.domain.ports.CategoryRepositoryPort;
import com.danasea.backend.modules.service.domain.ports.ServiceAvailabilityPort;
import com.danasea.backend.modules.service.domain.ports.ServiceImageRepositoryPort;
import com.danasea.backend.modules.service.domain.ports.ServiceOptionRepositoryPort;
import com.danasea.backend.modules.service.domain.ports.ServiceRepositoryPort;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.Optional;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class GetPublicServiceDetailUseCaseTest {

    @Mock
    private ServiceRepositoryPort serviceRepositoryPort;

    @Mock
    private RecordRecentlyViewedUseCase recordRecentlyViewedUseCase;

    @Mock
    private CategoryRepositoryPort categoryRepositoryPort;

    @Mock
    private ServiceImageRepositoryPort serviceImageRepositoryPort;

    @Mock
    private ServiceAvailabilityPort serviceAvailabilityPort;

    @Mock
    private ServiceOptionRepositoryPort serviceOptionRepositoryPort;

    @InjectMocks
    private GetPublicServiceDetailUseCase getServiceDetailUseCase;

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(strings = {"vi", "en"})
    void execute_ShouldReturnDetailAndIncrementViewCount(String language) {
        UUID serviceId = UUID.randomUUID();
        UUID userId = UUID.randomUUID();
        String sessionId = "session123";
        
        Service service = new Service();
        service.setId(serviceId);
        service.setName("Detail Service");
        service.setViewCount(5);
        service.setWeatherSensitive(true);
        UUID categoryId = UUID.randomUUID();
        service.setCategoryId(categoryId);

        Category category = new Category();
        category.setName("Diving");
        ServiceImage image = new ServiceImage();
        image.setUrl("https://cdn.example/service.jpg");

        when(serviceRepositoryPort.findPublishedById(serviceId)).thenReturn(Optional.of(service));
        when(categoryRepositoryPort.findById(categoryId)).thenReturn(Optional.of(category));
        when(serviceImageRepositoryPort.findByServiceId(serviceId)).thenReturn(List.of(image));
        when(serviceAvailabilityPort.findAvailableSlots(serviceId))
                .thenReturn(List.of("2026-09-24T08:00:00"));
        when(serviceOptionRepositoryPort.findByServiceIdAndStatus(serviceId, OptionStatus.ACTIVE))
                .thenReturn(List.of());

        var previous = org.springframework.context.i18n.LocaleContextHolder.getLocaleContext();
        ServiceDetailResult result;
        try {
            org.springframework.context.i18n.LocaleContextHolder.setLocale(java.util.Locale.forLanguageTag(language));
            result = getServiceDetailUseCase.execute(serviceId, userId, sessionId);
        } finally {
            org.springframework.context.i18n.LocaleContextHolder.setLocaleContext(previous);
        }
        boolean vi = language.equals("vi");
        assertThat(result.getSafetyRules()).contains(vi ? "tốc độ gió tối đa" : "maximum wind speed");
        assertThat(result.getRefundPolicy()).contains(vi ? "Hoàn 100%" : "100% more than 24 hours");
        assertThat(result.getRefundPolicy()).doesNotStartWith("Refund policy:");
        assertThat(result.getCancellationPolicy()).contains(vi ? "hủy miễn phí" : "Free cancellation");

        assertThat(result.getName()).isEqualTo("Detail Service");
        assertThat(result.getViewCount()).isEqualTo(6); // Incremented logic in mapping
        assertThat(result.getCategoryName()).isEqualTo("Diving");
        assertThat(result.getImageUrls()).containsExactly("https://cdn.example/service.jpg");
        assertThat(result.getAvailableSlots()).containsExactly("2026-09-24T08:00:00");
        
        verify(serviceRepositoryPort, times(1)).incrementViewCount(serviceId, ServiceStatus.PUBLISHED);
        verify(recordRecentlyViewedUseCase, times(1)).execute(serviceId, userId, sessionId);
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(strings = {"vi", "en"})
    void execute_WithRefundPolicyEngine_UsesLocalizedSummaryWithoutPrefix(String language) {
        UUID serviceId = UUID.randomUUID();
        Service service = new Service();
        service.setId(serviceId);
        service.setName("Engine Service");
        service.setWeatherSensitive(false);
        when(serviceRepositoryPort.findPublishedById(serviceId)).thenReturn(Optional.of(service));
        when(serviceImageRepositoryPort.findByServiceId(serviceId)).thenReturn(List.of());
        when(serviceAvailabilityPort.findAvailableSlots(serviceId)).thenReturn(List.of());
        when(serviceOptionRepositoryPort.findByServiceIdAndStatus(serviceId, OptionStatus.ACTIVE)).thenReturn(List.of());

        var useCase = new GetPublicServiceDetailUseCase(
                serviceRepositoryPort,
                recordRecentlyViewedUseCase,
                categoryRepositoryPort,
                serviceImageRepositoryPort,
                serviceAvailabilityPort,
                null,
                serviceOptionRepositoryPort,
                null,
                null,
                new com.danasea.backend.modules.order.domain.services.RefundPolicyEngine()
        );
        useCase.setLocalizedMessageService(com.danasea.backend.shared.i18n.LocalizedMessageService.standalone());

        var previous = org.springframework.context.i18n.LocaleContextHolder.getLocaleContext();
        ServiceDetailResult result;
        try {
            org.springframework.context.i18n.LocaleContextHolder.setLocale(java.util.Locale.forLanguageTag(language));
            result = useCase.execute(serviceId, null, null);
        } finally {
            org.springframework.context.i18n.LocaleContextHolder.setLocaleContext(previous);
        }

        boolean vi = language.equals("vi");
        assertThat(result.getSafetyRules()).contains(vi ? "áo phao trong suốt hoạt động" : "worn at all times");
        assertThat(result.getRefundPolicy()).contains(vi ? "Hoàn 100%" : "100% more than 24 hours");
        assertThat(result.getRefundPolicy()).doesNotStartWith("Refund policy:");
        assertThat(result.getCancellationPolicy()).contains(vi ? "hủy miễn phí" : "Free cancellation");
    }

    @Test
    void execute_WithoutLocaleContext_DefaultsToVietnamese() {
        UUID serviceId = UUID.randomUUID();
        Service service = new Service();
        service.setId(serviceId);
        service.setName("Default Locale Service");
        service.setWeatherSensitive(true);
        when(serviceRepositoryPort.findPublishedById(serviceId)).thenReturn(Optional.of(service));
        when(serviceImageRepositoryPort.findByServiceId(serviceId)).thenReturn(List.of());
        when(serviceAvailabilityPort.findAvailableSlots(serviceId)).thenReturn(List.of());
        when(serviceOptionRepositoryPort.findByServiceIdAndStatus(serviceId, OptionStatus.ACTIVE)).thenReturn(List.of());

        var useCase = new GetPublicServiceDetailUseCase(
                serviceRepositoryPort,
                recordRecentlyViewedUseCase,
                categoryRepositoryPort,
                serviceImageRepositoryPort,
                serviceAvailabilityPort,
                null,
                serviceOptionRepositoryPort,
                null,
                null,
                new com.danasea.backend.modules.order.domain.services.RefundPolicyEngine()
        );

        var previous = org.springframework.context.i18n.LocaleContextHolder.getLocaleContext();
        ServiceDetailResult result;
        try {
            org.springframework.context.i18n.LocaleContextHolder.resetLocaleContext();
            result = useCase.execute(serviceId, null, null);
        } finally {
            org.springframework.context.i18n.LocaleContextHolder.setLocaleContext(previous);
        }

        assertThat(result.getRefundPolicy()).contains("Hoàn 100%");
        assertThat(result.getCancellationPolicy()).contains("hủy miễn phí");
        assertThat(result.getSafetyRules()).contains("tốc độ gió tối đa", "không có thông tin");
    }

    @Test
    void execute_WhenDraftService_ShouldThrow404() {
        UUID serviceId = UUID.randomUUID();
        when(serviceRepositoryPort.findPublishedById(serviceId)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> getServiceDetailUseCase.execute(serviceId, null, null))
                .isInstanceOf(ServiceNotFoundException.class);
                
        verify(serviceRepositoryPort, never()).incrementViewCount(any(), any());
        verify(recordRecentlyViewedUseCase, never()).execute(any(), any(), any());
    }

    @Test
    void execute_WithLocalizedContentSelector_LocalizesServiceAndCategoryName() {
        UUID serviceId = UUID.randomUUID();
        UUID categoryId = UUID.randomUUID();

        Service service = new Service();
        service.setId(serviceId);
        service.setName("Lặn ngắm san hô");
        service.setNameEn("Coral Snorkeling");
        service.setCategoryId(categoryId);
        service.setWeatherSensitive(false);

        Category category = new Category();
        category.setId(categoryId);
        category.setName("Lặn biển");
        category.setNameEn("Scuba & Snorkeling");

        when(serviceRepositoryPort.findPublishedById(serviceId)).thenReturn(Optional.of(service));
        when(categoryRepositoryPort.findById(categoryId)).thenReturn(Optional.of(category));
        when(serviceImageRepositoryPort.findByServiceId(serviceId)).thenReturn(List.of());
        when(serviceAvailabilityPort.findAvailableSlots(serviceId)).thenReturn(List.of());
        when(serviceOptionRepositoryPort.findByServiceIdAndStatus(serviceId, OptionStatus.ACTIVE))
                .thenReturn(List.of());

        var useCase = new GetPublicServiceDetailUseCase(
                serviceRepositoryPort,
                recordRecentlyViewedUseCase,
                categoryRepositoryPort,
                serviceImageRepositoryPort,
                serviceAvailabilityPort,
                new com.danasea.backend.shared.i18n.LocalizedContentSelector(),
                serviceOptionRepositoryPort,
                null,
                null,
                null
        );

        var previous = org.springframework.context.i18n.LocaleContextHolder.getLocaleContext();
        try {
            org.springframework.context.i18n.LocaleContextHolder.setLocale(java.util.Locale.ENGLISH);
            ServiceDetailResult enResult = useCase.execute(serviceId, null, null);
            assertThat(enResult.getName()).isEqualTo("Coral Snorkeling");
            assertThat(enResult.getCategoryName()).isEqualTo("Scuba & Snorkeling");

            org.springframework.context.i18n.LocaleContextHolder.setLocale(java.util.Locale.forLanguageTag("vi"));
            ServiceDetailResult viResult = useCase.execute(serviceId, null, null);
            assertThat(viResult.getName()).isEqualTo("Lặn ngắm san hô");
            assertThat(viResult.getCategoryName()).isEqualTo("Lặn biển");
        } finally {
            org.springframework.context.i18n.LocaleContextHolder.setLocaleContext(previous);
        }
    }
}
