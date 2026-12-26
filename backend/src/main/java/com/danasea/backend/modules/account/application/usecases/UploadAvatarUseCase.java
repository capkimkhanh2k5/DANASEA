package com.danasea.backend.modules.account.application.usecases;

import com.danasea.backend.modules.account.application.api.AccountInternalApi;
import com.danasea.backend.modules.account.domain.models.User;
import com.danasea.backend.modules.service.application.ports.FileStoragePort;
import com.danasea.backend.modules.service.application.usecases.helpers.FileSignatureValidator;
import com.danasea.backend.security.authorization.domain.exceptions.AccessDeniedException;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import java.util.Set;

@Service
@RequiredArgsConstructor
public class UploadAvatarUseCase {

    private static final Set<String> ALLOWED_CONTENT_TYPES = Set.of(
            "image/jpeg",
            "image/png",
            "image/webp"
    );

    private static final long MAX_FILE_SIZE = 5L * 1024 * 1024; // 5MB
    private static final String STORAGE_FOLDER = "avatars";

    private final AccountInternalApi accountInternalApi;
    private final FileStoragePort fileStoragePort;

    /**
     * Validates and uploads a user avatar image, updating the user's avatarUrl.
     */
    @Transactional
    public User execute(String email, MultipartFile file) {
        User user = accountInternalApi.findUserByEmail(email)
                .orElseThrow(AccessDeniedException::new);

        byte[] validatedBytes = FileSignatureValidator.readAndValidate(
                file,
                ALLOWED_CONTENT_TYPES,
                MAX_FILE_SIZE
        );

        String originalFilename = file.getOriginalFilename();
        if (originalFilename == null || originalFilename.isBlank()) {
            originalFilename = "avatar";
        }

        String fileUrl = fileStoragePort.uploadFile(validatedBytes, originalFilename, STORAGE_FOLDER);
        user.setAvatarUrl(fileUrl);
        return accountInternalApi.saveUser(user);
    }
}
