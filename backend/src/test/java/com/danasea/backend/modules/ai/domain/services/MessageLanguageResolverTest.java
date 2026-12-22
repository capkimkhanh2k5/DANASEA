package com.danasea.backend.modules.ai.domain.services;

import static org.junit.jupiter.api.Assertions.assertEquals;

import org.junit.jupiter.api.Test;

import com.danasea.backend.shared.i18n.SupportedLanguage;

class MessageLanguageResolverTest {

    @Test
    void resolvesAccentedAndUnaccentedVietnameseEvenWhenAppLocaleIsEnglish() {
        assertEquals(SupportedLanguage.VI,
                MessageLanguageResolver.resolve("Chính sách hoàn tiền thế nào?", SupportedLanguage.EN));
        assertEquals(SupportedLanguage.VI,
                MessageLanguageResolver.resolve("cho toi hoi chinh sach hoan tien", SupportedLanguage.EN));
        assertEquals(SupportedLanguage.VI,
                MessageLanguageResolver.resolve("gia tour sup ngay mai bao nhieu", SupportedLanguage.EN));
        assertEquals(SupportedLanguage.VI,
                MessageLanguageResolver.resolve("DANASEA huong dan gi ve danh gia rui ro?", SupportedLanguage.EN));
    }

    @Test
    void resolvesEnglishEvenWhenAppLocaleIsVietnamese() {
        assertEquals(SupportedLanguage.EN,
                MessageLanguageResolver.resolve("What does DANASEA recommend for “Assess risk and moderate content”?",
                        SupportedLanguage.VI));
        assertEquals(SupportedLanguage.EN,
                MessageLanguageResolver.resolve("Find a kayak tour under 900000 VND tomorrow",
                        SupportedLanguage.VI));
        assertEquals(SupportedLanguage.EN,
                MessageLanguageResolver.resolve("Refund?", SupportedLanguage.VI));
    }

    @Test
    void fallsBackToUiLanguageForAmbiguousInputsAndThirdLanguages() {
        // Branch 3: ambiguous / short codes
        assertEquals(SupportedLanguage.EN,
                MessageLanguageResolver.resolve("OK", SupportedLanguage.EN));
        assertEquals(SupportedLanguage.VI,
                MessageLanguageResolver.resolve("#ORD-7A2F1C4D", SupportedLanguage.VI));
        assertEquals(SupportedLanguage.EN,
                MessageLanguageResolver.resolve("?", SupportedLanguage.EN));

        // Branch 4: third languages (Korean, Japanese, Chinese, French, Spanish)
        assertEquals(SupportedLanguage.VI,
                MessageLanguageResolver.resolve("환불 정책이 어떻게 되나요?", SupportedLanguage.VI));
        assertEquals(SupportedLanguage.EN,
                MessageLanguageResolver.resolve("キャンセルポリシーを教えてください", SupportedLanguage.EN));
        assertEquals(SupportedLanguage.EN,
                MessageLanguageResolver.resolve("退款政策是什么？", SupportedLanguage.EN));
        assertEquals(SupportedLanguage.VI,
                MessageLanguageResolver.resolve("Bonjour, quelle est la politique d'annulation ?", SupportedLanguage.VI));
        assertEquals(SupportedLanguage.EN,
                MessageLanguageResolver.resolve("Hola, ¿cuál es la política de reembolso?", SupportedLanguage.EN));
        assertEquals(SupportedLanguage.EN,
                MessageLanguageResolver.resolve("Cual es la politica de reembolso?", SupportedLanguage.EN));
        assertEquals(SupportedLanguage.VI,
                MessageLanguageResolver.resolve("Hola, ¿cuál es la política de reembolso?", SupportedLanguage.VI));
    }
}
