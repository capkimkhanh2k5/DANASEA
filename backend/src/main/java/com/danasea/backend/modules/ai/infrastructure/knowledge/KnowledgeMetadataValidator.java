package com.danasea.backend.modules.ai.infrastructure.knowledge;

import java.util.HashSet;
import java.util.Set;
import java.util.regex.Pattern;

import org.springframework.stereotype.Component;

/**
 * Validates the complete knowledge corpus bundle before any database mutation runs.
 */
@Component
public class KnowledgeMetadataValidator {

    private static final Set<String> ALLOWED_LOCALES = Set.of("vi", "en");
    private static final Set<String> ALLOWED_AUDIENCES = Set.of("customer", "vendor", "admin");
    private static final Set<String> ALLOWED_STATUSES = Set.of("draft", "approved", "revoked");
    private static final Pattern SAFE_SECTION_ID = Pattern.compile("^[a-z0-9][a-z0-9_-]*$");

    public void validate(KnowledgeManifestLoader.LoadedCorpus corpus) {
        if (corpus == null) {
            throw new IllegalStateException("Knowledge corpus cannot be null");
        }
        if (corpus.corpusVersion() == null || corpus.corpusVersion().isBlank()) {
            throw new IllegalStateException("Knowledge manifest must declare a non-blank corpusVersion");
        }
        if (corpus.documents() == null || corpus.documents().isEmpty()) {
            throw new IllegalStateException("Knowledge manifest must include at least one document");
        }

        Set<String> seenKeys = new HashSet<>();
        for (KnowledgeManifestLoader.LoadedDocument doc : corpus.documents()) {
            validateDocument(doc, seenKeys);
        }
    }

    private void validateDocument(KnowledgeManifestLoader.LoadedDocument doc, Set<String> seenKeys) {
        if (doc.docId() == null || doc.docId().isBlank()) {
            throw new IllegalStateException("Manifest document is missing docId");
        }
        if (doc.locale() == null || !ALLOWED_LOCALES.contains(doc.locale())) {
            throw new IllegalStateException(doc.docId() + ": invalid locale " + doc.locale());
        }
        if (doc.audience() == null || !ALLOWED_AUDIENCES.contains(doc.audience())) {
            throw new IllegalStateException(doc.docId() + ": invalid audience " + doc.audience());
        }
        if (doc.status() == null || !ALLOWED_STATUSES.contains(doc.status())) {
            throw new IllegalStateException(doc.docId() + ": invalid status " + doc.status());
        }
        if (!seenKeys.add(doc.compositeKey())) {
            throw new IllegalStateException("Duplicate manifest entry for " + doc.compositeKey());
        }
        if (doc.title() == null || doc.title().isBlank()) {
            throw new IllegalStateException(doc.compositeKey() + ": missing H1 document title");
        }

        if (!doc.indexable()) {
            return;
        }

        if (!"approved".equals(doc.status())) {
            throw new IllegalStateException(
                    doc.compositeKey() + ": indexable document must have status=approved (was " + doc.status() + ")");
        }
        if (doc.version() == null || doc.version().isBlank()) {
            throw new IllegalStateException(doc.compositeKey() + ": indexable document missing version");
        }
        if (doc.effectiveFrom() == null) {
            throw new IllegalStateException(doc.compositeKey() + ": indexable document missing effectiveFrom");
        }
        if (doc.canonicalUrl() == null || doc.canonicalUrl().isBlank()) {
            throw new IllegalStateException(doc.compositeKey() + ": indexable document missing canonicalUrl");
        }
        if ("customer".equals(doc.audience()) && !doc.canonicalUrl().startsWith("/policy/")) {
            throw new IllegalStateException(
                    doc.compositeKey() + ": customer canonicalUrl must start with /policy/");
        }
        if (doc.declaredSectionIds() == null || doc.declaredSectionIds().isEmpty()) {
            throw new IllegalStateException(doc.compositeKey() + ": indexable document missing sectionIds");
        }
        if (doc.declaredSectionIds().size() != doc.sections().size()) {
            throw new IllegalStateException(doc.compositeKey()
                    + ": declared sectionIds (" + doc.declaredSectionIds().size()
                    + ") != markdown ## sections (" + doc.sections().size() + ")");
        }

        Set<String> seenSections = new HashSet<>();
        for (KnowledgeManifestLoader.LoadedSection section : doc.sections()) {
            if (section.sectionId() == null || !SAFE_SECTION_ID.matcher(section.sectionId()).matches()) {
                throw new IllegalStateException(
                        doc.compositeKey() + ": invalid sectionId " + section.sectionId());
            }
            if (!seenSections.add(section.sectionId())) {
                throw new IllegalStateException(
                        doc.compositeKey() + ": duplicate sectionId " + section.sectionId());
            }
            if (section.content() == null || section.content().isBlank()) {
                throw new IllegalStateException(
                        doc.compositeKey() + "#" + section.sectionId() + ": section content cannot be blank");
            }
        }
    }
}
