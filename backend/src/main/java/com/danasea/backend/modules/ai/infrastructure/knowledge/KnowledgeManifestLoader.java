package com.danasea.backend.modules.ai.infrastructure.knowledge;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

import org.springframework.core.io.Resource;
import org.springframework.core.io.ResourceLoader;
import org.springframework.stereotype.Component;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * Loads the DataRAG manifest and markdown files either from an external read-only mount
 * ({@code ai.knowledge.source-dir}) or from packaged classpath resources ({@code classpath:rag/}).
 */
@Component
public class KnowledgeManifestLoader {

    private static final String CLASSPATH_PREFIX = "classpath:rag/";

    private final ResourceLoader resourceLoader;
    private final ObjectMapper objectMapper;

    public KnowledgeManifestLoader(ResourceLoader resourceLoader, ObjectMapper objectMapper) {
        this.resourceLoader = resourceLoader;
        this.objectMapper = objectMapper;
    }

    public LoadedCorpus load(String externalSourceDir) {
        boolean useExternal = externalSourceDir != null && !externalSourceDir.isBlank();
        String origin = useExternal ? "external-dir" : "classpath";

        byte[] manifestBytes = readBytes(useExternal, externalSourceDir, "manifest.json");
        String manifestSha = sha256(manifestBytes);
        JsonNode root;
        try {
            root = objectMapper.readTree(new String(manifestBytes, StandardCharsets.UTF_8));
        } catch (RuntimeException ex) {
            throw new IllegalStateException("Failed to parse knowledge manifest JSON", ex);
        }

        String corpusVersion = textOrNull(root.get("corpusVersion"));
        JsonNode docsNode = root.get("documents");
        if (docsNode == null || !docsNode.isArray()) {
            throw new IllegalStateException("Knowledge manifest is missing documents array");
        }

        List<LoadedDocument> documents = new ArrayList<>();
        for (JsonNode entry : docsNode) {
            String docId = textOrNull(entry.get("id"));
            String path = textOrNull(entry.get("path"));
            String audience = textOrNull(entry.get("audience"));
            String locale = textOrNull(entry.get("locale"));
            String version = textOrNull(entry.get("version"));
            String status = textOrNull(entry.get("status"));
            boolean indexable = entry.path("indexable").asBoolean(false);
            String effectiveFromRaw = textOrNull(entry.get("effectiveFrom"));
            OffsetDateTime effectiveFrom = effectiveFromRaw == null ? null : OffsetDateTime.parse(effectiveFromRaw);
            String canonicalUrl = textOrNull(entry.get("canonicalUrl"));
            UUID ownerVendorId = parseUuidOrNull(textOrNull(entry.get("ownerVendorId")));
            String requiredPermission = textOrNull(entry.get("requiredPermission"));

            List<String> declaredSectionIds = new ArrayList<>();
            JsonNode secNode = entry.get("sectionIds");
            if (secNode != null && secNode.isArray()) {
                for (JsonNode item : secNode) {
                    if (item.isString()) {
                        declaredSectionIds.add(item.asString());
                    }
                }
            }

            byte[] markdownBytes = readBytes(useExternal, externalSourceDir, path);
            String contentSha = sha256(markdownBytes);
            String markdown = new String(markdownBytes, StandardCharsets.UTF_8);
            ParsedMarkdown parsed = parseMarkdown(markdown, declaredSectionIds);

            documents.add(new LoadedDocument(
                    docId,
                    locale,
                    audience,
                    ownerVendorId,
                    requiredPermission,
                    version,
                    status,
                    indexable,
                    parsed.title(),
                    canonicalUrl,
                    path,
                    contentSha,
                    effectiveFrom,
                    markdown,
                    declaredSectionIds,
                    parsed.sections()));
        }

        return new LoadedCorpus(corpusVersion, manifestSha, origin, documents);
    }

    private byte[] readBytes(boolean useExternal, String externalDir, String relativePath) {
        validateRelativePath(relativePath);
        if (useExternal) {
            Path base = Path.of(externalDir).toAbsolutePath().normalize();
            Path target = base.resolve(relativePath).normalize();
            if (!target.startsWith(base)) {
                throw new IllegalStateException("Unsafe corpus file path: " + relativePath);
            }
            if (!Files.isRegularFile(target)) {
                throw new IllegalStateException("Missing corpus file in external dir: " + relativePath);
            }
            try {
                return Files.readAllBytes(target);
            } catch (IOException ex) {
                throw new IllegalStateException("Failed reading external corpus file: " + relativePath, ex);
            }
        }
        Resource resource = resourceLoader.getResource(CLASSPATH_PREFIX + relativePath);
        if (!resource.exists()) {
            throw new IllegalStateException("Missing bundled corpus resource: " + relativePath);
        }
        try (InputStream in = resource.getInputStream()) {
            return in.readAllBytes();
        } catch (IOException ex) {
            throw new IllegalStateException("Failed reading bundled corpus resource: " + relativePath, ex);
        }
    }

    private static void validateRelativePath(String path) {
        if (path == null || path.isBlank() || path.startsWith("/") || path.contains("..")) {
            throw new IllegalStateException("Invalid relative corpus path: " + path);
        }
    }

    private static ParsedMarkdown parseMarkdown(String markdown, List<String> declaredSectionIds) {
        String[] lines = markdown.replace("\r\n", "\n").split("\n");
        String docTitle = "";
        List<RawSection> rawSections = new ArrayList<>();
        String currentHeading = null;
        StringBuilder currentBody = new StringBuilder();

        for (String line : lines) {
            if (line.startsWith("# ") && docTitle.isEmpty()) {
                docTitle = line.substring(2).trim();
                continue;
            }
            if (line.startsWith("## ")) {
                if (currentHeading != null) {
                    rawSections.add(new RawSection(currentHeading, currentBody.toString().trim()));
                }
                currentHeading = line.substring(3).trim();
                currentBody = new StringBuilder();
                continue;
            }
            if (currentHeading != null) {
                currentBody.append(line).append('\n');
            }
        }
        if (currentHeading != null) {
            rawSections.add(new RawSection(currentHeading, currentBody.toString().trim()));
        }

        List<LoadedSection> sections = new ArrayList<>();
        for (int i = 0; i < rawSections.size(); i++) {
            RawSection raw = rawSections.get(i);
            String sectionId = i < declaredSectionIds.size()
                    ? declaredSectionIds.get(i)
                    : slugifyHeading(raw.heading(), i + 1);
            sections.add(new LoadedSection(sectionId, i + 1, raw.heading(), raw.content()));
        }
        return new ParsedMarkdown(docTitle, sections);
    }

    private static String slugifyHeading(String heading, int index) {
        String normalized = KnowledgeTextNormalizer.normalize(heading).replace(' ', '-');
        return normalized.isBlank() ? "section-" + index : normalized;
    }

    private static String textOrNull(JsonNode node) {
        if (node == null || node.isNull()) {
            return null;
        }
        String value = node.asString(null);
        return value == null || value.isBlank() ? null : value.trim();
    }

    private static UUID parseUuidOrNull(String value) {
        return value == null ? null : UUID.fromString(value);
    }

    private static String sha256(byte[] bytes) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(digest.digest(bytes));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 unavailable", ex);
        }
    }

    private record RawSection(String heading, String content) { }

    private record ParsedMarkdown(String title, List<LoadedSection> sections) { }

    public record LoadedCorpus(
            String corpusVersion,
            String manifestSha256,
            String sourceOrigin,
            List<LoadedDocument> documents) { }

    public record LoadedDocument(
            String docId,
            String locale,
            String audience,
            UUID ownerVendorId,
            String requiredPermission,
            String version,
            String status,
            boolean indexable,
            String title,
            String canonicalUrl,
            String sourcePath,
            String contentSha256,
            OffsetDateTime effectiveFrom,
            String bodyMarkdown,
            List<String> declaredSectionIds,
            List<LoadedSection> sections) {
        public String compositeKey() {
            return (docId == null ? "" : docId) + "|" + (locale == null ? "" : locale.toLowerCase(Locale.ROOT));
        }
    }

    public record LoadedSection(
            String sectionId,
            int order,
            String sectionTitle,
            String content) { }
}
