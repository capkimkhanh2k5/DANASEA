package com.danasea.backend.modules.admin.presentation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import com.danasea.backend.modules.audit.application.api.AuditLogInternalApi;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;

import com.danasea.backend.modules.admin.presentation.AdminSystemConfigController.CommissionRuleDto;
import com.danasea.backend.modules.admin.presentation.AdminSystemConfigController.ConfigDto;
import com.danasea.backend.modules.admin.presentation.AdminSystemConfigController.UpdateCommissionRuleRequest;
import com.danasea.backend.modules.admin.presentation.AdminSystemConfigController.UpdateConfigRequest;
import com.danasea.backend.modules.service.infrastructure.persistence.repositories.JpaCategoryRepository;
import com.danasea.backend.modules.systemconfig.infrastructure.persistence.entities.CommissionRuleJpaEntity;
import com.danasea.backend.modules.systemconfig.infrastructure.persistence.entities.SystemConfigJpaEntity;
import com.danasea.backend.modules.systemconfig.infrastructure.persistence.repositories.JpaCommissionRuleRepository;
import com.danasea.backend.modules.systemconfig.infrastructure.persistence.repositories.JpaSystemConfigRepository;

class AdminSystemConfigControllerTest {

    private final JpaSystemConfigRepository repository = mock(JpaSystemConfigRepository.class);
    private final JpaCommissionRuleRepository commissionRuleRepository = mock(JpaCommissionRuleRepository.class);
    private final JpaCategoryRepository categoryRepository = mock(JpaCategoryRepository.class);
    private final AuditLogInternalApi auditLogInternalApi = mock(AuditLogInternalApi.class);
    private final AdminSystemConfigController controller = new AdminSystemConfigController(
            repository,
            commissionRuleRepository,
            categoryRepository,
            auditLogInternalApi
    );
    private final UUID adminId = UUID.randomUUID();

    @BeforeEach
    void setUpSecurity() {
        var auth = new UsernamePasswordAuthenticationToken(adminId.toString(), null, List.of(new SimpleGrantedAuthority("ROLE_ADMIN")));
        SecurityContextHolder.getContext().setAuthentication(auth);
    }

    @AfterEach
    void clearSecurity() {
        SecurityContextHolder.clearContext();
    }

    @Test
    @DisplayName("Admin can retrieve all system configs")
    void getAllConfigsReturnsList() {
        SystemConfigJpaEntity entity = new SystemConfigJpaEntity();
        entity.setId(UUID.randomUUID());
        entity.setKey("PLATFORM_COMMISSION_RATE");
        entity.setValue("10.0");
        entity.setDescription("Tỷ lệ hoa hồng mặc định sàn (%)");
        entity.setUpdatedAt(OffsetDateTime.now());

        when(repository.findAll()).thenReturn(List.of(entity));

        ResponseEntity<List<ConfigDto>> response = controller.getAllConfigs();
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(response.getBody()).hasSize(1);
        assertThat(response.getBody().get(0).key()).isEqualTo("PLATFORM_COMMISSION_RATE");
        assertThat(response.getBody().get(0).value()).isEqualTo("10.0");
    }

    @Test
    @DisplayName("Admin can update PLATFORM_COMMISSION_RATE with valid percentage")
    void updateCommissionRateSuccess() {
        SystemConfigJpaEntity entity = new SystemConfigJpaEntity();
        entity.setId(UUID.randomUUID());
        entity.setKey("PLATFORM_COMMISSION_RATE");
        entity.setValue("10.0");

        when(repository.findByKey("PLATFORM_COMMISSION_RATE")).thenReturn(Optional.of(entity));
        when(repository.save(any(SystemConfigJpaEntity.class))).thenAnswer(inv -> inv.getArgument(0));

        ResponseEntity<ConfigDto> response = controller.updateConfig(
                "PLATFORM_COMMISSION_RATE",
                new UpdateConfigRequest("12", "Updated rate"));

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(response.getBody().value()).isEqualTo("12");
        assertThat(response.getBody().description()).isEqualTo("Updated rate");
        verify(repository).save(entity);

        verify(auditLogInternalApi).recordTransactionalAuditLog(
                eq(adminId),
                eq("SYSTEM_CONFIG_UPDATED"),
                eq("SYSTEM_CONFIG"),
                eq(entity.getId()),
                argThat(meta -> meta.contains("\"key\":\"PLATFORM_COMMISSION_RATE\"")
                        && meta.contains("\"previousValue\":\"10.0\"")
                        && meta.contains("\"newValue\":\"12\"")
                        && !meta.contains("description")
                        && !meta.contains("Updated rate"))
        );
    }

    @Test
    void nonAllowlistedConfigKeepsValuesAndDescriptionOutOfAudit() {
        String key = "UPSTREAM_CREDENTIAL";
        SystemConfigJpaEntity entity = new SystemConfigJpaEntity();
        entity.setId(UUID.randomUUID());
        entity.setKey(key);
        entity.setValue("old credential fixture");
        when(repository.findByKey(key)).thenReturn(Optional.of(entity));
        when(repository.save(any(SystemConfigJpaEntity.class))).thenAnswer(inv -> inv.getArgument(0));

        ResponseEntity<ConfigDto> response = controller.updateConfig(
                key, new UpdateConfigRequest("new credential fixture", "private notes fixture"));

        assertThat(response.getBody().value()).isEqualTo("new credential fixture");
        verify(auditLogInternalApi).recordTransactionalAuditLog(
                eq(adminId), eq("SYSTEM_CONFIG_UPDATED"), eq("SYSTEM_CONFIG"), eq(entity.getId()),
                argThat(meta -> meta.contains("\"key\":\"UPSTREAM_CREDENTIAL\"")
                        && !meta.contains("old credential fixture")
                        && !meta.contains("new credential fixture")
                        && !meta.contains("private notes fixture")));
    }

    @Test
    void allowlistedConfigOmitsLegacyValueThatIsNotItsDeclaredType() {
        String key = "SAFETY_REBATE_ENABLED";
        SystemConfigJpaEntity entity = new SystemConfigJpaEntity();
        entity.setId(UUID.randomUUID());
        entity.setKey(key);
        entity.setValue("legacy free text fixture");
        when(repository.findByKey(key)).thenReturn(Optional.of(entity));
        when(repository.save(any(SystemConfigJpaEntity.class))).thenAnswer(inv -> inv.getArgument(0));

        controller.updateConfig(key, new UpdateConfigRequest("false", null));

        verify(auditLogInternalApi).recordTransactionalAuditLog(
                eq(adminId), eq("SYSTEM_CONFIG_UPDATED"), eq("SYSTEM_CONFIG"), eq(entity.getId()),
                argThat(meta -> meta.contains("\"newValue\":\"false\"") && !meta.contains("legacy free text fixture")));
    }

    @Test
    void booleanConfigRejectsInvalidTextBeforeRecordingAudit() {
        assertThatThrownBy(() -> controller.updateConfig(
                "SAFETY_REBATE_ENABLED", new UpdateConfigRequest("arbitrary text fixture", null)))
                .isInstanceOf(IllegalArgumentException.class);

        verify(auditLogInternalApi, never()).recordTransactionalAuditLog(any(), any(), any(), any(), any());
    }

    @Test
    @DisplayName("Admin updating PLATFORM_COMMISSION_RATE with negative rate throws IllegalArgumentException")
    void updateCommissionRateNegativeThrows() {
        assertThatThrownBy(() -> controller.updateConfig(
                "PLATFORM_COMMISSION_RATE",
                new UpdateConfigRequest("-5", "Invalid")))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("between 0% and 100%");

        verify(auditLogInternalApi, never()).recordTransactionalAuditLog(any(), any(), any(), any(), any());
    }

    @Test
    @DisplayName("Admin updating PLATFORM_COMMISSION_RATE with over 100% throws IllegalArgumentException")
    void updateCommissionRateOver100Throws() {
        assertThatThrownBy(() -> controller.updateConfig(
                "PLATFORM_COMMISSION_RATE",
                new UpdateConfigRequest("105", "Invalid")))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("between 0% and 100%");

        verify(auditLogInternalApi, never()).recordTransactionalAuditLog(any(), any(), any(), any(), any());
    }

    @Test
    @DisplayName("Admin updating PLATFORM_COMMISSION_RATE with fractional percentage throws IllegalArgumentException")
    void updateCommissionRateDecimalThrows() {
        for (String decimal : List.of("12.25", "12.5", "0.5")) {
            assertThatThrownBy(() -> controller.updateConfig(
                    "PLATFORM_COMMISSION_RATE",
                    new UpdateConfigRequest(decimal, "Invalid decimal")))
                    .isInstanceOf(IllegalArgumentException.class)
                    .hasMessageContaining("integer percentage");
        }

        verify(auditLogInternalApi, never()).recordTransactionalAuditLog(any(), any(), any(), any(), any());
    }

    @Test
    @DisplayName("Admin updating SAFETY_REBATE_RATE still accepts P0-1 decimal fraction payload")
    void updateSafetyRebateRateAllowsDecimalFractionPayload() {
        SystemConfigJpaEntity entity = new SystemConfigJpaEntity();
        entity.setId(UUID.randomUUID());
        entity.setKey("SAFETY_REBATE_RATE");
        entity.setValue("2.0");

        when(repository.findByKey("SAFETY_REBATE_RATE")).thenReturn(Optional.of(entity));
        when(repository.save(any(SystemConfigJpaEntity.class))).thenAnswer(inv -> inv.getArgument(0));

        ResponseEntity<ConfigDto> response = controller.updateConfig(
                "SAFETY_REBATE_RATE",
                new UpdateConfigRequest("0.02", "Safety rebate 2%"));

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(response.getBody().value()).isEqualTo("0.02");
        verify(repository).save(entity);
    }

    @Test
    @DisplayName("Admin can retrieve all dynamic commission rules")
    void getCommissionRulesReturnsOrderedList() {
        CommissionRuleJpaEntity rule = new CommissionRuleJpaEntity();
        rule.setId(UUID.randomUUID());
        rule.setRuleCode("ONBOARDING_NEW_VENDOR_90D");
        rule.setRuleName("Ưu đãi Đối tác mới (3 tháng đầu)");
        rule.setTargetType("ONBOARDING");
        rule.setCommissionRate(new BigDecimal("0.0500"));
        rule.setDurationDays(90);
        rule.setPriority(100);
        rule.setIsActive(true);

        when(categoryRepository.findAll()).thenReturn(List.of());
        when(commissionRuleRepository.findAllByOrderByPriorityDescCreatedAtAsc()).thenReturn(List.of(rule));

        ResponseEntity<List<CommissionRuleDto>> response = controller.getCommissionRules();
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(response.getBody()).hasSize(1);
        assertThat(response.getBody().get(0).ruleCode()).isEqualTo("ONBOARDING_NEW_VENDOR_90D");
        assertThat(response.getBody().get(0).commissionRatePercent()).isEqualByComparingTo("5");
    }

    @Test
    @DisplayName("Admin can update commission rule rate, duration, and active status")
    void updateCommissionRuleSuccess() {
        UUID ruleId = UUID.randomUUID();
        CommissionRuleJpaEntity rule = new CommissionRuleJpaEntity();
        rule.setId(ruleId);
        rule.setRuleCode("CATEGORY_THUE_SUP");
        rule.setRuleName("Thuê ván SUP");
        rule.setTargetType("CATEGORY");
        rule.setCommissionRate(new BigDecimal("0.0700"));
        rule.setPriority(50);
        rule.setIsActive(true);

        when(commissionRuleRepository.findByIdForUpdate(ruleId)).thenReturn(Optional.of(rule));
        when(commissionRuleRepository.save(any(CommissionRuleJpaEntity.class))).thenAnswer(inv -> inv.getArgument(0));

        ResponseEntity<CommissionRuleDto> response = controller.updateCommissionRule(
                ruleId,
                new UpdateCommissionRuleRequest(new BigDecimal("8"), null, false, "Điều chỉnh phí mùa cao điểm")
        );

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(response.getBody().commissionRate()).isEqualByComparingTo("0.0800");
        assertThat(response.getBody().commissionRatePercent()).isEqualByComparingTo("8");
        assertThat(response.getBody().isActive()).isFalse();
        assertThat(response.getBody().description()).isEqualTo("Điều chỉnh phí mùa cao điểm");

        verify(auditLogInternalApi).recordTransactionalAuditLog(
                eq(adminId),
                eq("COMMISSION_RULE_UPDATED"),
                eq("COMMISSION_RULE"),
                eq(ruleId),
                argThat(meta -> meta.contains("\"ruleCode\":\"CATEGORY_THUE_SUP\"")
                        && meta.contains("\"previousRate\":7")
                        && meta.contains("\"newRate\":8")
                        && meta.contains("\"isActive\":false")
                        && !meta.contains("description")
                        && !meta.contains("Điều chỉnh phí mùa cao điểm"))
        );
    }

    @Test
    @DisplayName("Admin updating commission rule with invalid percentage throws and does not record audit log")
    void updateCommissionRuleInvalidRateThrows() {
        UUID ruleId = UUID.randomUUID();
        CommissionRuleJpaEntity rule = new CommissionRuleJpaEntity();
        rule.setId(ruleId);
        rule.setCommissionRate(new BigDecimal("0.0500"));

        when(commissionRuleRepository.findByIdForUpdate(ruleId)).thenReturn(Optional.of(rule));

        assertThatThrownBy(() -> controller.updateCommissionRule(
                ruleId,
                new UpdateCommissionRuleRequest(new BigDecimal("150"), null, true, "Invalid")
        )).isInstanceOf(IllegalArgumentException.class);

        verify(auditLogInternalApi, never()).recordTransactionalAuditLog(any(), any(), any(), any(), any());
    }

    @Test
    @DisplayName("Admin updating commission rule with fractional percentage throws and does not record audit log")
    void updateCommissionRuleDecimalRateThrows() {
        UUID ruleId = UUID.randomUUID();
        CommissionRuleJpaEntity rule = new CommissionRuleJpaEntity();
        rule.setId(ruleId);
        rule.setCommissionRate(new BigDecimal("0.0500"));

        when(commissionRuleRepository.findByIdForUpdate(ruleId)).thenReturn(Optional.of(rule));

        for (BigDecimal decimal : List.of(new BigDecimal("8.5"), new BigDecimal("12.25"))) {
            assertThatThrownBy(() -> controller.updateCommissionRule(
                    ruleId,
                    new UpdateCommissionRuleRequest(decimal, null, true, "Invalid decimal")
            )).isInstanceOf(IllegalArgumentException.class)
                    .hasMessageContaining("integer");
        }

        verify(auditLogInternalApi, never()).recordTransactionalAuditLog(any(), any(), any(), any(), any());
    }
}
