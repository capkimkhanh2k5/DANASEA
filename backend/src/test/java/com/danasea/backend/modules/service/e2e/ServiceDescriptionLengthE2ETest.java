package com.danasea.backend.modules.service.e2e;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.danasea.backend.modules.service.domain.models.ServiceStatus;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.JsonNode;

@DisplayName("Services: TEXT description length & search_vector E2E")
public class ServiceDescriptionLengthE2ETest extends BaseServiceE2ETest {

    @Autowired
    private JdbcTemplate jdbcTemplate;

    private static String exactParagraphText(int length, String prefix, String tailToken) {
        String body = prefix + "\n\nĐiểm nổi bật:\n- Trang bị áo phao tiêu chuẩn.\n";
        String suffix = " " + tailToken;
        int fill = length - body.length() - suffix.length();
        assertThat(fill).isGreaterThan(0);
        String filled = body + "a".repeat(fill) + suffix;
        assertThat(filled).hasSize(length);
        return filled;
    }

    @Test
    @DisplayName("Create accepts 1500 and 5000 chars with newlines, rejects 5001 chars")
    void createAcceptsUpTo5000AndRejects5001() throws Exception {
        String desc1500Vi = exactParagraphText(1500, "Khám phá rạn san hô Sơn Trà.", "tailcreatevi");
        String desc1500En = exactParagraphText(1500, "Son Tra coral snorkeling.", "tailcreateen");

        Map<String, Object> payload1500 = standardPayload();
        payload1500.put("description", desc1500Vi);
        payload1500.put("descriptionEn", desc1500En);

        JsonNode created1500 = create(payload1500);
        UUID id1500 = id(created1500);
        assertThat(created1500.path("description").asText()).isEqualTo(desc1500Vi);
        assertThat(created1500.path("descriptionEn").asText()).isEqualTo(desc1500En);

        Boolean ftsVi = jdbcTemplate.queryForObject(
                "SELECT search_vector @@ plainto_tsquery('simple', 'tailcreatevi') FROM services WHERE id = ?",
                Boolean.class, id1500);
        Boolean ftsEn = jdbcTemplate.queryForObject(
                "SELECT search_vector @@ plainto_tsquery('simple', 'tailcreateen') FROM services WHERE id = ?",
                Boolean.class, id1500);
        assertThat(ftsVi).isTrue();
        assertThat(ftsEn).isTrue();

        String desc5000 = exactParagraphText(5000, "Giới hạn tối đa 5000 ký tự.", "tailmax5000");
        Map<String, Object> payload5000 = standardPayload();
        payload5000.put("description", desc5000);
        payload5000.put("descriptionEn", desc5000);
        JsonNode created5000 = create(payload5000);
        assertThat(created5000.path("description").asText()).hasSize(5000);
        assertThat(created5000.path("descriptionEn").asText()).hasSize(5000);

        Map<String, Object> payload5001Vi = standardPayload();
        payload5001Vi.put("description", "x".repeat(5001));
        mockMvc.perform(body(authenticateAsVendorA(post(VENDOR_API_BASE)), payload5001Vi))
                .andExpect(status().isBadRequest());

        Map<String, Object> payload5001En = standardPayload();
        payload5001En.put("descriptionEn", "y".repeat(5001));
        mockMvc.perform(body(authenticateAsVendorA(post(VENDOR_API_BASE)), payload5001En))
                .andExpect(status().isBadRequest());
    }

    @Test
    @DisplayName("Update accepts 5000 chars and rejects 5001 chars while keeping FTS active")
    void updateAcceptsUpTo5000AndRejects5001() throws Exception {
        UUID serviceId = seed(ServiceStatus.DRAFT).getId();

        String desc5000Vi = exactParagraphText(5000, "Cập nhật trải nghiệm dài.", "tailupdatevi");
        String desc5000En = exactParagraphText(5000, "Updated long experience.", "tailupdateen");

        JsonNode updated = update(serviceId, Map.of(
                "description", desc5000Vi,
                "descriptionEn", desc5000En));
        assertThat(updated.path("description").asText()).isEqualTo(desc5000Vi);
        assertThat(updated.path("descriptionEn").asText()).isEqualTo(desc5000En);

        Boolean ftsUpdated = jdbcTemplate.queryForObject(
                "SELECT search_vector @@ plainto_tsquery('simple', 'tailupdatevi') "
                        + "AND search_vector @@ plainto_tsquery('simple', 'tailupdateen') "
                        + "FROM services WHERE id = ?",
                Boolean.class, serviceId);
        assertThat(ftsUpdated).isTrue();

        mockMvc.perform(body(authenticateAsVendorA(patch(VENDOR_API_BASE + "/" + serviceId)),
                        Map.of("description", "x".repeat(5001))))
                .andExpect(status().isBadRequest());

        mockMvc.perform(body(authenticateAsVendorA(patch(VENDOR_API_BASE + "/" + serviceId)),
                        Map.of("descriptionEn", "y".repeat(5001))))
                .andExpect(status().isBadRequest());
    }
}
