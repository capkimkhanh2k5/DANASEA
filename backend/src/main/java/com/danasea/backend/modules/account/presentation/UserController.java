package com.danasea.backend.modules.account.presentation;

import com.danasea.backend.modules.account.application.usecases.ChangePasswordUseCase;
import com.danasea.backend.modules.account.application.usecases.GetMyProfileUseCase;
import com.danasea.backend.modules.account.application.usecases.UpdateProfileUseCase;
import com.danasea.backend.modules.account.application.usecases.UploadAvatarUseCase;
import com.danasea.backend.modules.account.domain.models.User;
import com.danasea.backend.modules.account.presentation.dtos.ChangePasswordRequest;
import com.danasea.backend.modules.account.presentation.dtos.UpdateProfileRequest;
import com.danasea.backend.modules.account.presentation.dtos.UserProfileResponse;
import com.danasea.backend.modules.service.domain.exceptions.InvalidFileTypeException;
import com.danasea.backend.shared.i18n.LocalizedMessageService;
import com.danasea.backend.shared.presentation.ErrorResponse;

import jakarta.validation.Valid;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.security.Principal;

@RestController
@RequestMapping("/api/users")
public class UserController {

    private final GetMyProfileUseCase getMyProfileUseCase;
    private final UpdateProfileUseCase updateProfileUseCase;
    private final ChangePasswordUseCase changePasswordUseCase;
    private final UploadAvatarUseCase uploadAvatarUseCase;
    private LocalizedMessageService messages = LocalizedMessageService.standalone();

    @Autowired(required = false)
    void setLocalizedMessageService(LocalizedMessageService messages) {
        if (messages != null) {
            this.messages = messages;
        }
    }

    public UserController(
            GetMyProfileUseCase getMyProfileUseCase,
            UpdateProfileUseCase updateProfileUseCase,
            ChangePasswordUseCase changePasswordUseCase) {
        this(getMyProfileUseCase, updateProfileUseCase, changePasswordUseCase, null);
    }

    @Autowired
    public UserController(
            GetMyProfileUseCase getMyProfileUseCase,
            UpdateProfileUseCase updateProfileUseCase,
            ChangePasswordUseCase changePasswordUseCase,
            UploadAvatarUseCase uploadAvatarUseCase) {
        this.getMyProfileUseCase = getMyProfileUseCase;
        this.updateProfileUseCase = updateProfileUseCase;
        this.changePasswordUseCase = changePasswordUseCase;
        this.uploadAvatarUseCase = uploadAvatarUseCase;
    }

    @GetMapping("/me")
    public ResponseEntity<UserProfileResponse> getMyProfile(Principal principal) {
        if (principal == null || principal.getName() == null) {
            return ResponseEntity.status(401).build();
        }
        User user = getMyProfileUseCase.execute(principal.getName());
        return ResponseEntity.ok(mapToResponse(user));
    }

    @PatchMapping("/me")
    public ResponseEntity<UserProfileResponse> updateMyProfile(
            @Valid @RequestBody UpdateProfileRequest request,
            Principal principal) {
        if (principal == null || principal.getName() == null) {
            return ResponseEntity.status(401).build();
        }
        User updatedUser = updateProfileUseCase.execute(
                principal.getName(),
                request.fullName(),
                request.phone(),
                request.avatarUrl(),
                request.locale()
        );
        return ResponseEntity.ok(mapToResponse(updatedUser));
    }

    @PostMapping("/me/avatar")
    public ResponseEntity<UserProfileResponse> uploadMyAvatar(
            @RequestParam("file") MultipartFile file,
            Principal principal) {
        if (principal == null || principal.getName() == null) {
            return ResponseEntity.status(401).build();
        }
        if (uploadAvatarUseCase == null) {
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).build();
        }
        User updatedUser = uploadAvatarUseCase.execute(principal.getName(), file);
        return ResponseEntity.ok(mapToResponse(updatedUser));
    }

    @ExceptionHandler(InvalidFileTypeException.class)
    public ResponseEntity<ErrorResponse> handleInvalidFileType(InvalidFileTypeException ex) {
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                .body(new ErrorResponse("INVALID_FILE_TYPE", messages.get("error.invalid_file_type")));
    }

    @PostMapping("/me/change-password")
    public ResponseEntity<Void> changePassword(
            @Valid @RequestBody ChangePasswordRequest request,
            Principal principal) {
        if (principal == null || principal.getName() == null) {
            return ResponseEntity.status(401).build();
        }
        changePasswordUseCase.execute(
                principal.getName(),
                request.currentPassword(),
                request.newPassword()
        );
        return ResponseEntity.ok().build();
    }

    private UserProfileResponse mapToResponse(User user) {
        return new UserProfileResponse(
                user.getId(),
                user.getEmail(),
                user.getFullName(),
                user.getPhone(),
                user.getAvatarUrl(),
                user.getLocale(),
                user.getRole() != null ? user.getRole().name() : null,
                user.getIsEmailVerified()
        );
    }
}
