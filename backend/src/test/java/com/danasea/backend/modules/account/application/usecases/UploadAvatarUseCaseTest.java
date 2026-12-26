package com.danasea.backend.modules.account.application.usecases;

import com.danasea.backend.modules.account.application.api.AccountInternalApi;
import com.danasea.backend.modules.account.domain.models.Role;
import com.danasea.backend.modules.account.domain.models.User;
import com.danasea.backend.modules.service.application.ports.FileStoragePort;
import com.danasea.backend.modules.service.domain.exceptions.InvalidFileTypeException;
import com.danasea.backend.security.authorization.domain.exceptions.AccessDeniedException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;

import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

class UploadAvatarUseCaseTest {

    private AccountInternalApi accountInternalApi;
    private FileStoragePort fileStoragePort;
    private UploadAvatarUseCase uploadAvatarUseCase;

    @BeforeEach
    void setUp() {
        accountInternalApi = mock(AccountInternalApi.class);
        fileStoragePort = mock(FileStoragePort.class);
        uploadAvatarUseCase = new UploadAvatarUseCase(accountInternalApi, fileStoragePort);
    }

    @Test
    void execute_ValidPng_UploadsAndSavesAvatarUrl() {
        String email = "customer@example.com";
        User user = new User();
        user.setEmail(email);
        user.setRole(Role.CUSTOMER);

        byte[] pngBytes = new byte[]{(byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00};
        MockMultipartFile file = new MockMultipartFile("file", "avatar.png", "image/png", pngBytes);

        when(accountInternalApi.findUserByEmail(email)).thenReturn(Optional.of(user));
        when(fileStoragePort.uploadFile(any(byte[].class), eq("avatar.png"), eq("avatars")))
                .thenReturn("https://res.cloudinary.com/demo/image/upload/avatars/avatar.png");
        when(accountInternalApi.saveUser(any(User.class))).thenAnswer(inv -> inv.getArgument(0));

        User result = uploadAvatarUseCase.execute(email, file);

        assertEquals("https://res.cloudinary.com/demo/image/upload/avatars/avatar.png", result.getAvatarUrl());
        verify(fileStoragePort, times(1)).uploadFile(any(byte[].class), eq("avatar.png"), eq("avatars"));
        verify(accountInternalApi, times(1)).saveUser(user);
    }

    @Test
    void execute_UserNotFound_ThrowsAccessDenied() {
        MockMultipartFile file = new MockMultipartFile("file", "avatar.png", "image/png", new byte[]{1});
        when(accountInternalApi.findUserByEmail("missing@example.com")).thenReturn(Optional.empty());

        assertThrows(AccessDeniedException.class,
                () -> uploadAvatarUseCase.execute("missing@example.com", file));

        verifyNoInteractions(fileStoragePort);
        verify(accountInternalApi, never()).saveUser(any());
    }

    @Test
    void execute_EmptyOrInvalidFile_ThrowsInvalidFileType() {
        String email = "customer@example.com";
        User user = new User();
        user.setEmail(email);
        when(accountInternalApi.findUserByEmail(email)).thenReturn(Optional.of(user));

        MockMultipartFile emptyFile = new MockMultipartFile("file", "empty.png", "image/png", new byte[0]);
        assertThrows(InvalidFileTypeException.class, () -> uploadAvatarUseCase.execute(email, emptyFile));

        MockMultipartFile invalidContent = new MockMultipartFile("file", "fake.png", "image/png", "not-png".getBytes());
        assertThrows(InvalidFileTypeException.class, () -> uploadAvatarUseCase.execute(email, invalidContent));

        verifyNoInteractions(fileStoragePort);
        verify(accountInternalApi, never()).saveUser(any());
    }
}
