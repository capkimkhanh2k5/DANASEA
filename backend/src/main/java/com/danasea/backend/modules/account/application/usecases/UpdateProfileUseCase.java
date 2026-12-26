package com.danasea.backend.modules.account.application.usecases;

import com.danasea.backend.modules.account.application.api.AccountInternalApi;
import com.danasea.backend.modules.account.domain.models.User;
import com.danasea.backend.security.authorization.domain.exceptions.AccessDeniedException;

import lombok.RequiredArgsConstructor;
import org.springframework.transaction.annotation.Transactional;
import com.danasea.backend.shared.i18n.SupportedLanguage;
import com.danasea.backend.shared.i18n.UnsupportedLanguageException;

@RequiredArgsConstructor
public class UpdateProfileUseCase {
    private final AccountInternalApi accountInternalApi;

    @Transactional
    public User execute(String email, String fullName, String avatarUrl, String locale) {
        return execute(email, fullName, null, avatarUrl, locale);
    }

    @Transactional
    public User execute(String email, String fullName, String phone, String avatarUrl, String locale) {
        User user = accountInternalApi.findUserByEmail(email)
                .orElseThrow(() -> new AccessDeniedException());
        
        if (fullName != null) {
            user.setFullName(fullName);
        }
        if (phone != null) {
            String trimmedPhone = phone.trim();
            user.setPhone(trimmedPhone.isEmpty() ? null : trimmedPhone);
        }
        if (avatarUrl != null) {
            user.setAvatarUrl(avatarUrl);
        }
        if (locale != null) {
            user.setLocale(SupportedLanguage.fromTag(locale)
                    .orElseThrow(() -> new UnsupportedLanguageException(locale))
                    .code());
        }
        
        return accountInternalApi.saveUser(user);
    }
}
