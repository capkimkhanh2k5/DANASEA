package com.danasea.backend.modules.account.presentation;
import com.danasea.backend.shared.presentation.GlobalExceptionHandler;

import com.danasea.backend.modules.account.application.usecases.ChangePasswordUseCase;
import com.danasea.backend.modules.account.application.usecases.GetMyProfileUseCase;
import com.danasea.backend.modules.account.application.usecases.UpdateProfileUseCase;
import com.danasea.backend.modules.account.application.usecases.UploadAvatarUseCase;
import com.danasea.backend.modules.account.domain.models.Role;
import com.danasea.backend.modules.account.domain.models.User;
import com.danasea.backend.modules.service.domain.exceptions.InvalidFileTypeException;
import com.danasea.backend.security.authentication.domain.exceptions.InvalidCredentialsException;
import org.springframework.context.i18n.LocaleContextHolder;
import java.util.Locale;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.security.Principal;
import java.util.UUID;

import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@ExtendWith(MockitoExtension.class)
class UserControllerTest {

    private MockMvc mockMvc;
    private ObjectMapper objectMapper = JsonMapper.builder().build();

    @Mock
    private GetMyProfileUseCase getMyProfileUseCase;

    @Mock
    private UpdateProfileUseCase updateProfileUseCase;

    @Mock
    private ChangePasswordUseCase changePasswordUseCase;

    @Mock
    private UploadAvatarUseCase uploadAvatarUseCase;

    @InjectMocks
    private UserController userController;

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.standaloneSetup(userController)
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    void getMyProfile_WithoutToken_Returns401() throws Exception {
        mockMvc.perform(get("/api/users/me"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void getMyProfile_WithValidToken_Returns200() throws Exception {
        Principal mockPrincipal = mock(Principal.class);
        when(mockPrincipal.getName()).thenReturn("test@example.com");

        User user = new User();
        user.setId(UUID.randomUUID());
        user.setEmail("test@example.com");
        user.setFullName("Test User");
        user.setRole(Role.CUSTOMER);
        user.setIsEmailVerified(true);

        when(getMyProfileUseCase.execute("test@example.com")).thenReturn(user);

        mockMvc.perform(get("/api/users/me")
                .principal(mockPrincipal))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.email").value("test@example.com"))
                .andExpect(jsonPath("$.fullName").value("Test User"))
                .andExpect(jsonPath("$.role").value("CUSTOMER"));
    }

    @Test
    void updateMyProfile_MassAssignmentProtection() throws Exception {
        Principal mockPrincipal = mock(Principal.class);
        when(mockPrincipal.getName()).thenReturn("test@example.com");

        User updatedUser = new User();
        updatedUser.setId(UUID.randomUUID());
        updatedUser.setEmail("test@example.com");
        updatedUser.setFullName("New Name");
        updatedUser.setRole(Role.CUSTOMER); // Should remain CUSTOMER

        when(updateProfileUseCase.execute("test@example.com", "New Name", null, null, null))
                .thenReturn(updatedUser);

        // Sending payload with "role": "ADMIN" to attempt mass assignment
        String jsonPayload = """
                {
                  "fullName": "New Name",
                  "role": "ADMIN"
                }
                """;

        mockMvc.perform(patch("/api/users/me")
                .principal(mockPrincipal)
                .contentType(MediaType.APPLICATION_JSON)
                .content(jsonPayload))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.fullName").value("New Name"))
                .andExpect(jsonPath("$.role").value("CUSTOMER")); // Role is unchanged in response
    }

    @Test
    void changePassword_WrongCurrentPassword_Returns400() throws Exception {
        Principal mockPrincipal = mock(Principal.class);
        when(mockPrincipal.getName()).thenReturn("test@example.com");

        doThrow(new InvalidCredentialsException())
                .when(changePasswordUseCase).execute("test@example.com", "wrongPassword", "NewPassword123!");

        String jsonPayload = """
                {
                  "currentPassword": "wrongPassword",
                  "newPassword": "NewPassword123!"
                }
                """;

        mockMvc.perform(post("/api/users/me/change-password")
                .principal(mockPrincipal)
                .contentType(MediaType.APPLICATION_JSON)
                .content(jsonPayload))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("INVALID_CREDENTIALS"));
    }

    @Test
    void changePassword_Success_Returns200() throws Exception {
        Principal mockPrincipal = mock(Principal.class);
        when(mockPrincipal.getName()).thenReturn("test@example.com");

        doNothing().when(changePasswordUseCase).execute("test@example.com", "oldPassword", "NewPassword123!");

        String jsonPayload = """
                {
                  "currentPassword": "oldPassword",
                  "newPassword": "NewPassword123!"
                }
                """;

        mockMvc.perform(post("/api/users/me/change-password")
                .principal(mockPrincipal)
                .contentType(MediaType.APPLICATION_JSON)
                .content(jsonPayload))
                .andExpect(status().isOk());
    }

    @Test
    void updateMyProfile_WithPhone_Returns200() throws Exception {
        Principal mockPrincipal = mock(Principal.class);
        when(mockPrincipal.getName()).thenReturn("test@example.com");

        User updatedUser = new User();
        updatedUser.setId(UUID.randomUUID());
        updatedUser.setEmail("test@example.com");
        updatedUser.setPhone("0905123456");
        updatedUser.setRole(Role.CUSTOMER);

        when(updateProfileUseCase.execute("test@example.com", null, "0905123456", null, null))
                .thenReturn(updatedUser);

        String jsonPayload = """
                {
                  "phone": "0905123456"
                }
                """;

        mockMvc.perform(patch("/api/users/me")
                .principal(mockPrincipal)
                .contentType(MediaType.APPLICATION_JSON)
                .content(jsonPayload))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.phone").value("0905123456"));
    }

    @Test
    void uploadMyAvatar_WithValidFile_Returns200() throws Exception {
        Principal mockPrincipal = mock(Principal.class);
        when(mockPrincipal.getName()).thenReturn("test@example.com");

        MockMultipartFile file = new MockMultipartFile(
                "file",
                "avatar.png",
                MediaType.IMAGE_PNG_VALUE,
                new byte[]{(byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A}
        );

        User updatedUser = new User();
        updatedUser.setId(UUID.randomUUID());
        updatedUser.setEmail("test@example.com");
        updatedUser.setAvatarUrl("https://res.cloudinary.com/demo/image/upload/avatars/avatar.png");
        updatedUser.setRole(Role.CUSTOMER);

        when(uploadAvatarUseCase.execute("test@example.com", file)).thenReturn(updatedUser);

        mockMvc.perform(multipart("/api/users/me/avatar")
                .file(file)
                .principal(mockPrincipal))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.avatarUrl").value("https://res.cloudinary.com/demo/image/upload/avatars/avatar.png"));
    }

    @Test
    void uploadMyAvatar_WithInvalidFileType_ReturnsLocalized400() throws Exception {
        Principal mockPrincipal = mock(Principal.class);
        when(mockPrincipal.getName()).thenReturn("test@example.com");

        MockMultipartFile file = new MockMultipartFile(
                "file",
                "avatar.txt",
                MediaType.TEXT_PLAIN_VALUE,
                "not-an-image".getBytes()
        );

        when(uploadAvatarUseCase.execute("test@example.com", file))
                .thenThrow(new InvalidFileTypeException("raw internal file validation leak"));

        LocaleContextHolder.setLocale(Locale.ENGLISH);
        try {
            mockMvc.perform(multipart("/api/users/me/avatar")
                    .file(file)
                    .principal(mockPrincipal))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.code").value("INVALID_FILE_TYPE"))
                    .andExpect(jsonPath("$.message").value("Invalid file type."));
        } finally {
            LocaleContextHolder.resetLocaleContext();
        }
    }
}
