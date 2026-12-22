package com.danasea.backend.modules.service.presentation.controllers;

import com.danasea.backend.modules.service.application.ports.FileStoragePort;
import com.danasea.backend.modules.service.application.usecases.DeleteServiceVideoUseCase;
import com.danasea.backend.modules.service.application.usecases.UploadServiceVideoUseCase;
import com.danasea.backend.modules.service.domain.ports.VendorPort;
import com.danasea.backend.modules.service.presentation.handlers.ServiceExceptionHandler;
import com.danasea.backend.modules.vendor.domain.models.Vendor;
import com.danasea.backend.security.authentication.application.ports.TokenProvider;
import com.danasea.backend.security.authentication.application.ports.UserAccountPort;
import com.danasea.backend.security.authorization.application.ports.AuthorizationPort;
import io.github.bucket4j.redis.lettuce.cas.LettuceBasedProxyManager;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.provisioning.InMemoryUserDetailsManager;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import java.util.Optional;
import java.util.UUID;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;
import org.springframework.http.MediaType;

@WebMvcTest(controllers = VendorServiceVideoController.class)
@Import({ VendorServiceVideoControllerTest.TestSecurityConfig.class, ServiceExceptionHandler.class })
class VendorServiceVideoControllerTest {

    @TestConfiguration
    @EnableWebSecurity
    @EnableMethodSecurity
    static class TestSecurityConfig {
        @Bean
        SecurityFilterChain testSecurityFilterChain(HttpSecurity http) throws Exception {
            return http
                    .csrf(AbstractHttpConfigurer::disable)
                    .exceptionHandling(ex -> ex
                            .authenticationEntryPoint((req, res, authEx) -> res.sendError(401, "Unauthorized")))
                    .authorizeHttpRequests(auth -> auth.anyRequest().authenticated())
                    .build();
        }

        @Bean
        UserDetailsService testUserDetailsService() {
            return new InMemoryUserDetailsManager();
        }
    }

    @Autowired
    private MockMvc mockMvc;

    @MockitoBean
    private UploadServiceVideoUseCase uploadServiceVideoUseCase;
    @MockitoBean
    private DeleteServiceVideoUseCase deleteServiceVideoUseCase;
    @MockitoBean
    private VendorPort vendorPort;
    @MockitoBean
    private TokenProvider tokenProvider;
    @MockitoBean
    private UserAccountPort userAccountPort;
    @MockitoBean
    private AuthorizationPort authorizationPort;
    @MockitoBean
    private LettuceBasedProxyManager<byte[]> lettuceBasedProxyManager;

    @Test
    void vendorCanUploadServiceVideo() throws Exception {
        UUID userId = UUID.randomUUID();
        UUID vendorId = UUID.randomUUID();
        UUID serviceId = UUID.randomUUID();
        Vendor vendor = new Vendor();
        vendor.setId(vendorId);
        when(vendorPort.findByUserId(userId)).thenReturn(Optional.of(vendor));
        when(uploadServiceVideoUseCase.execute(eq(serviceId), eq(vendorId), any()))
                .thenReturn("https://res.cloudinary.com/xmxguqpi/video/upload/v1/services/promo.mp4");

        MockMultipartFile file = new MockMultipartFile(
                "file", "promo.mp4", "video/mp4", new byte[] {0, 0, 0, 24, 'f', 't', 'y', 'p', 'i', 's', 'o', 'm'}
        );

        mockMvc.perform(multipart("/api/vendor/services/" + serviceId + "/video")
                        .file(file)
                        .with(user(userId.toString()).roles("VENDOR")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.serviceId").value(serviceId.toString()))
                .andExpect(jsonPath("$.videoUrl").value("https://res.cloudinary.com/xmxguqpi/video/upload/v1/services/promo.mp4"));
    }

    @Test
    void vendorCanDeleteServiceVideo() throws Exception {
        UUID userId = UUID.randomUUID();
        UUID vendorId = UUID.randomUUID();
        UUID serviceId = UUID.randomUUID();
        Vendor vendor = new Vendor();
        vendor.setId(vendorId);
        when(vendorPort.findByUserId(userId)).thenReturn(Optional.of(vendor));

        mockMvc.perform(delete("/api/vendor/services/" + serviceId + "/video")
                        .with(user(userId.toString()).roles("VENDOR")))
                .andExpect(status().isNoContent());

        verify(deleteServiceVideoUseCase).execute(serviceId, vendorId);
    }

    @Test
    void customerCannotUploadOrDeleteServiceVideo() throws Exception {
        UUID serviceId = UUID.randomUUID();
        MockMultipartFile file = new MockMultipartFile("file", "promo.mp4", "video/mp4", new byte[] {1, 2, 3});

        mockMvc.perform(multipart("/api/vendor/services/" + serviceId + "/video")
                        .file(file)
                        .with(user(UUID.randomUUID().toString()).roles("CUSTOMER")))
                .andExpect(status().isForbidden());

        mockMvc.perform(delete("/api/vendor/services/" + serviceId + "/video")
                        .with(user(UUID.randomUUID().toString()).roles("CUSTOMER")))
                .andExpect(status().isForbidden());
    }

    @Test
    void vendorCanRequestSignedUploadAndConfirmDirectVideoUpload() throws Exception {
        UUID userId = UUID.randomUUID();
        UUID vendorId = UUID.randomUUID();
        UUID serviceId = UUID.randomUUID();
        Vendor vendor = new Vendor();
        vendor.setId(vendorId);
        when(vendorPort.findByUserId(userId)).thenReturn(Optional.of(vendor));

        var signature = new FileStoragePort.VideoUploadSignature(
                "xmxguqpi",
                "key-1",
                1797920812L,
                "services/" + serviceId + "/videos",
                "ac_none,c_limit,fps_30,q_auto:good,vc_auto,w_720/mp4",
                true,
                "mp4,webm,mov",
                "sig-123",
                "https://api.cloudinary.com/v1_1/xmxguqpi/video/upload"
        );
        when(uploadServiceVideoUseCase.prepareDirectUpload(serviceId, vendorId)).thenReturn(signature);

        mockMvc.perform(post("/api/vendor/services/" + serviceId + "/video/upload-signature")
                        .with(user(userId.toString()).roles("VENDOR")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.cloudName").value("xmxguqpi"))
                .andExpect(jsonPath("$.signature").value("sig-123"))
                .andExpect(jsonPath("$.eagerAsync").value(true));

        String confirmedUrl = "https://res.cloudinary.com/xmxguqpi/video/upload/v1/services/" + serviceId + "/videos/clip.mp4";
        when(uploadServiceVideoUseCase.confirmDirectUpload(
                serviceId, vendorId, confirmedUrl, "services/" + serviceId + "/videos/clip", "1", "sig-ok", 4096L))
                .thenReturn(confirmedUrl);

        mockMvc.perform(put("/api/vendor/services/" + serviceId + "/video")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "secureUrl": "%s",
                                  "publicId": "services/%s/videos/clip",
                                  "version": "1",
                                  "signature": "sig-ok",
                                  "bytes": 4096
                                }
                                """.formatted(confirmedUrl, serviceId))
                        .with(user(userId.toString()).roles("VENDOR")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.serviceId").value(serviceId.toString()))
                .andExpect(jsonPath("$.videoUrl").value(confirmedUrl));
    }

    @Test
    void customerCannotAccessDirectVideoSignatureOrConfirmEndpoints() throws Exception {
        UUID serviceId = UUID.randomUUID();
        mockMvc.perform(post("/api/vendor/services/" + serviceId + "/video/upload-signature")
                        .with(user(UUID.randomUUID().toString()).roles("CUSTOMER")))
                .andExpect(status().isForbidden());

        mockMvc.perform(put("/api/vendor/services/" + serviceId + "/video")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"secureUrl\":\"x\",\"publicId\":\"y\",\"version\":\"1\",\"signature\":\"z\",\"bytes\":100}")
                        .with(user(UUID.randomUUID().toString()).roles("CUSTOMER")))
                .andExpect(status().isForbidden());
    }
}
