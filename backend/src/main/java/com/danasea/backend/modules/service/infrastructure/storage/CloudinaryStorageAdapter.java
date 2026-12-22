package com.danasea.backend.modules.service.infrastructure.storage;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import com.cloudinary.Cloudinary;
import com.cloudinary.Url;
import com.danasea.backend.modules.service.application.ports.FileStoragePort;
import com.danasea.backend.modules.service.domain.exceptions.FileStorageException;

public class CloudinaryStorageAdapter implements FileStoragePort {

    private static final Logger log = LoggerFactory.getLogger(CloudinaryStorageAdapter.class);
    private static final Pattern SIGNED_PATTERN = Pattern.compile("/s--[^/]+--/");
    private static final Pattern VERSION_PATTERN = Pattern.compile("(?:^|/)v(\\d+)/");
    private static final Pattern NUMERIC_VERSION_PATTERN = Pattern.compile("^\\d+$");
    private static final Set<String> ALLOWED_VIDEO_FORMATS = Set.of("mp4", "webm", "mov");
    private static final int VIDEO_UPLOAD_CHUNK_SIZE_BYTES = 6_000_000;
    public static final String VIDEO_EAGER_TRANSFORMS = String.join("|",
            "ac_none,c_limit,fps_30,q_auto:good,vc_auto,w_720/mp4",
            "ac_none,c_limit,fps_24,q_auto:eco,vc_auto,w_480/mp4",
            "ac_none,c_limit,fps_30,q_auto:good,vc_auto,w_720/webm",
            "ac_none,c_limit,fps_24,q_auto:eco,vc_auto,w_480/webm"
    );
    public static final String VIDEO_ALLOWED_FORMATS = "mp4,webm,mov";

    private final Cloudinary cloudinary;

    public CloudinaryStorageAdapter(Cloudinary cloudinary) {
        this.cloudinary = cloudinary;
    }

    @Override
    public String uploadFile(byte[] fileData, String originalFilename, String folder) {
        if (fileData == null || fileData.length == 0) {
            throw new FileStorageException("Cannot upload empty file.");
        }

        try {
            Map<String, Object> params = new HashMap<>();
            boolean isAuthenticated = false;
            if (folder != null && !folder.isBlank()) {
                params.put("folder", folder);
                if (folder.contains("document")) {
                    params.put("type", "authenticated");
                    isAuthenticated = true;
                }
            }
            params.put("resource_type", "auto");

            if (originalFilename != null && !originalFilename.isBlank()) {
                params.put("use_filename", true);
                params.put("unique_filename", true);
            }

            Map<?, ?> uploadResult = cloudinary.uploader().upload(fileData, params);
            String uploadedUrl = extractUploadedUrl(uploadResult);
            if (isAuthenticated) {
                return buildSignedCdnUrl(uploadResult, uploadedUrl);
            }

            return uploadedUrl;
        } catch (FileStorageException e) {
            throw e;
        } catch (Exception e) {
            log.error("Failed to upload file to Cloudinary: {}", e.getMessage(), e);
            throw new FileStorageException("Failed to upload file to Cloudinary: " + e.getMessage(), e);
        }
    }

    @Override
    public String uploadVideo(Path videoFile, String originalFilename, String folder) {
        if (videoFile == null || !Files.exists(videoFile)) {
            throw new FileStorageException("Video file does not exist for streaming upload.");
        }

        try {
            if (Files.size(videoFile) <= 0) {
                throw new FileStorageException("Cannot upload empty video file.");
            }

            Map<String, Object> params = new HashMap<>();
            if (folder != null && !folder.isBlank()) {
                params.put("folder", folder);
            }
            params.put("resource_type", "video");
            params.put("chunk_size", VIDEO_UPLOAD_CHUNK_SIZE_BYTES);
            params.put("eager", VIDEO_EAGER_TRANSFORMS);
            params.put("eager_async", true);
            if (originalFilename != null && !originalFilename.isBlank()) {
                params.put("use_filename", true);
                params.put("unique_filename", true);
            }

            Map<?, ?> uploadResult = cloudinary.uploader().uploadLarge(videoFile.toFile(), params);
            return extractUploadedUrl(uploadResult);
        } catch (FileStorageException e) {
            throw e;
        } catch (Exception e) {
            log.error("Failed to stream video to Cloudinary: {}", e.getMessage(), e);
            throw new FileStorageException("Failed to upload video to Cloudinary: " + e.getMessage(), e);
        }
    }

    @Override
    public VideoUploadSignature createSignedVideoUpload(String folder) {
        if (folder == null || folder.isBlank()) {
            throw new FileStorageException("Upload folder must not be blank.");
        }
        String cloudName = cloudinary.config != null ? cloudinary.config.cloudName : null;
        String apiKey = cloudinary.config != null ? cloudinary.config.apiKey : null;
        String apiSecret = cloudinary.config != null ? cloudinary.config.apiSecret : null;
        if (isBlank(cloudName) || isBlank(apiKey) || isBlank(apiSecret)) {
            throw new FileStorageException("Cloudinary credentials are not configured.");
        }

        long timestamp = Instant.now().getEpochSecond();
        Map<String, Object> paramsToSign = new HashMap<>();
        paramsToSign.put("allowed_formats", VIDEO_ALLOWED_FORMATS);
        paramsToSign.put("eager", VIDEO_EAGER_TRANSFORMS);
        paramsToSign.put("eager_async", "true");
        paramsToSign.put("folder", folder);
        paramsToSign.put("timestamp", timestamp);

        String signature = cloudinary.apiSignRequest(paramsToSign, apiSecret);
        String uploadUrl = "https://api.cloudinary.com/v1_1/" + cloudName + "/video/upload";

        return new VideoUploadSignature(
                cloudName,
                apiKey,
                timestamp,
                folder,
                VIDEO_EAGER_TRANSFORMS,
                true,
                VIDEO_ALLOWED_FORMATS,
                signature,
                uploadUrl
        );
    }

    @Override
    public Optional<String> verifyAndResolveUploadedVideo(
            String publicId,
            String version,
            String signature,
            String expectedFolder,
            long maxBytes) {
        if (isBlank(publicId) || isBlank(version) || isBlank(signature) || isBlank(expectedFolder) || maxBytes <= 0) {
            return Optional.empty();
        }
        String cloudName = cloudinary.config != null ? cloudinary.config.cloudName : null;
        String apiSecret = cloudinary.config != null ? cloudinary.config.apiSecret : null;
        if (isBlank(cloudName) || isBlank(apiSecret)) {
            return Optional.empty();
        }

        String trimmedPublicId = publicId.trim();
        String trimmedVersion = version.trim();
        if (!NUMERIC_VERSION_PATTERN.matcher(trimmedVersion).matches()) {
            return Optional.empty();
        }

        String normalizedFolder = expectedFolder.trim();
        String folderPrefix = normalizedFolder.endsWith("/") ? normalizedFolder : normalizedFolder + "/";
        if (!trimmedPublicId.startsWith(folderPrefix)
                || trimmedPublicId.contains("..")
                || trimmedPublicId.contains("?")
                || trimmedPublicId.contains("#")
                || trimmedPublicId.chars().anyMatch(Character::isWhitespace)) {
            return Optional.empty();
        }

        String expectedSignature = cloudinary.apiSignRequest(
                Map.of("public_id", trimmedPublicId, "version", trimmedVersion),
                apiSecret
        );
        if (expectedSignature == null || !MessageDigest.isEqual(
                expectedSignature.getBytes(StandardCharsets.UTF_8),
                signature.trim().getBytes(StandardCharsets.UTF_8))) {
            return Optional.empty();
        }

        Map<?, ?> resource;
        try {
            resource = cloudinary.api().resource(trimmedPublicId, Map.of("resource_type", "video"));
        } catch (Exception ex) {
            log.warn("Failed to verify uploaded video resource {} with Cloudinary Admin API: {}",
                    trimmedPublicId, ex.getMessage());
            return Optional.empty();
        }

        String resourceType = resource != null && resource.get("resource_type") instanceof String rt ? rt : null;
        String format = resource != null && resource.get("format") instanceof String fmt
                ? fmt.toLowerCase(Locale.ROOT)
                : null;
        long resourceBytes = resource != null && resource.get("bytes") instanceof Number num ? num.longValue() : -1L;
        Object versionObj = resource != null ? resource.get("version") : null;
        String resourceVersion = versionObj != null ? String.valueOf(versionObj) : null;

        if (!"video".equals(resourceType)
                || format == null
                || !ALLOWED_VIDEO_FORMATS.contains(format)
                || resourceBytes <= 0
                || resourceBytes > maxBytes
                || !trimmedVersion.equals(resourceVersion)) {
            log.warn("Rejected unverified or oversized direct video upload publicId={} type={} format={} bytes={} version={}",
                    trimmedPublicId, resourceType, format, resourceBytes, resourceVersion);
            destroyUnverifiedVideoQuietly(trimmedPublicId);
            return Optional.empty();
        }

        return Optional.of("https://res.cloudinary.com/"
                + cloudName
                + "/video/upload/v"
                + trimmedVersion
                + "/"
                + trimmedPublicId
                + "."
                + format);
    }

    private void destroyUnverifiedVideoQuietly(String publicId) {
        try {
            cloudinary.uploader().destroy(publicId, Map.of("resource_type", "video", "invalidate", true));
        } catch (Exception ex) {
            log.warn("Failed to destroy rejected direct video asset {}: {}", publicId, ex.getMessage());
        }
    }

    private String extractUploadedUrl(Map<?, ?> uploadResult) {
        if (uploadResult == null) {
            throw new FileStorageException("Cloudinary upload did not return a response.");
        }
        Object secureUrl = uploadResult.get("secure_url");
        if (secureUrl == null) {
            secureUrl = uploadResult.get("url");
        }
        if (secureUrl == null) {
            throw new FileStorageException("Cloudinary upload did not return a valid URL.");
        }
        return secureUrl.toString();
    }

    private static boolean isBlank(String value) {
        return value == null || value.isBlank();
    }

    @Override
    public void deleteFile(String fileUrl) {
        if (fileUrl == null || fileUrl.isBlank()) {
            return;
        }

        try {
            String publicId = extractPublicId(fileUrl);
            if (publicId == null || publicId.isBlank()) {
                log.warn("Could not extract publicId from fileUrl: {}", fileUrl);
                return;
            }

            Map<String, Object> params = new HashMap<>();
            params.put("invalidate", true);
            String resourceType = extractResourceType(fileUrl);
            if (!"image".equals(resourceType)) {
                params.put("resource_type", resourceType);
            }
            if (fileUrl.contains("/authenticated/")) {
                params.put("type", "authenticated");
            }

            cloudinary.uploader().destroy(publicId, params);
        } catch (Exception e) {
            log.error("Failed to delete file from Cloudinary: {}", e.getMessage(), e);
            throw new FileStorageException("Failed to delete file from Cloudinary: " + e.getMessage(), e);
        }
    }

    @Override
    public String generateDeliveryUrl(String fileUrl) {
        return generateDeliveryUrl(fileUrl, 0);
    }

    @Override
    public String generateDeliveryUrl(String fileUrl, int expirySeconds) {
        if (fileUrl == null || fileUrl.isBlank() || !fileUrl.contains("/authenticated/")) {
            return fileUrl;
        }

        // 1. If URL already has a valid CDN signature, return it directly
        if (isSignedAuthenticatedUrl(fileUrl)) {
            return fileUrl;
        }

        // 2. If authenticated but unsigned, generate Signed CDN Delivery URL using Cloudinary SDK
        try {
            String publicId = extractPublicId(fileUrl);
            if (publicId == null || publicId.isBlank()) {
                return fileUrl;
            }

            String version = extractVersion(fileUrl);
            String format = extractFormat(fileUrl);
            String resourceType = extractResourceType(fileUrl);

            return generateSignedCdnUrl(publicId, version, format, resourceType);
        } catch (Exception e) {
            log.warn("Failed to generate signed CDN delivery URL for {}: {}", fileUrl, e.getMessage());
            return fileUrl;
        }
    }

    public boolean isSignedAuthenticatedUrl(String fileUrl) {
        if (fileUrl == null || fileUrl.isBlank() || !fileUrl.contains("/authenticated/")) {
            return false;
        }
        return SIGNED_PATTERN.matcher(fileUrl).find();
    }

    public String generateSignedCdnUrl(String publicId, String version, String format, String resourceType) {
        Url urlBuilder = cloudinary.url();
        if (resourceType != null && !resourceType.isBlank()) {
            urlBuilder.resourceType(resourceType);
        } else {
            urlBuilder.resourceType("image");
        }
        urlBuilder.type("authenticated");
        urlBuilder.secure(true);
        urlBuilder.signed(true);
        if (version != null && !version.isBlank()) {
            urlBuilder.version(version);
        }
        String cleanPublicId = publicId;
        if (format != null && !format.isBlank()) {
            if (cleanPublicId.endsWith("." + format)) {
                cleanPublicId = cleanPublicId.substring(0, cleanPublicId.length() - format.length() - 1);
            }
            urlBuilder.format(format);
        }
        return urlBuilder.generate(cleanPublicId);
    }

    private String buildSignedCdnUrl(Map<?, ?> uploadResult, String fallbackUrl) {
        try {
            String publicId = (String) uploadResult.get("public_id");
            if (publicId == null || publicId.isBlank()) {
                return generateDeliveryUrl(fallbackUrl);
            }

            Object versionObj = uploadResult.get("version");
            String version = versionObj != null ? String.valueOf(versionObj) : null;
            String format = (String) uploadResult.get("format");
            String resourceType = (String) uploadResult.get("resource_type");
            if (resourceType == null || resourceType.isBlank()) {
                resourceType = "image";
            }

            return generateSignedCdnUrl(publicId, version, format, resourceType);
        } catch (Exception e) {
            log.warn("Failed to build signed CDN URL from upload result: {}", e.getMessage());
            return generateDeliveryUrl(fallbackUrl);
        }
    }

    public String extractPublicId(String fileUrl) {
        if (fileUrl == null || fileUrl.isBlank()) {
            return null;
        }

        if (!fileUrl.startsWith("http://") && !fileUrl.startsWith("https://")) {
            return fileUrl;
        }

        int uploadIndex = fileUrl.indexOf("/upload/");
        int authIndex = fileUrl.indexOf("/authenticated/");
        int prefixLength;
        int startIndex;
        if (uploadIndex != -1) {
            startIndex = uploadIndex;
            prefixLength = "/upload/".length();
        } else if (authIndex != -1) {
            startIndex = authIndex;
            prefixLength = "/authenticated/".length();
        } else {
            return fileUrl;
        }

        String pathAfterUpload = fileUrl.substring(startIndex + prefixLength);

        // Strip signature if present (e.g. "s--signature--/")
        if (pathAfterUpload.matches("^s--[^/]+--/.*")) {
            pathAfterUpload = pathAfterUpload.substring(pathAfterUpload.indexOf('/') + 1);
        }

        // Strip version or transformations followed by version (e.g. "v1234567890/" or "c_fill,w_300/v1234567890/")
        if (pathAfterUpload.matches("^v\\d+/.*")) {
            pathAfterUpload = pathAfterUpload.substring(pathAfterUpload.indexOf('/') + 1);
        } else {
            int vIndex = pathAfterUpload.indexOf("/v");
            if (vIndex != -1) {
                int slashAfterV = pathAfterUpload.indexOf('/', vIndex + 2);
                if (slashAfterV != -1 && pathAfterUpload.substring(vIndex + 2, slashAfterV).matches("\\d+")) {
                    pathAfterUpload = pathAfterUpload.substring(slashAfterV + 1);
                }
            }
        }

        // Remove query parameters if present before stripping extension
        int queryIndex = pathAfterUpload.indexOf('?');
        if (queryIndex != -1) {
            pathAfterUpload = pathAfterUpload.substring(0, queryIndex);
        }

        int dotIndex = pathAfterUpload.lastIndexOf('.');
        if (dotIndex != -1) {
            pathAfterUpload = pathAfterUpload.substring(0, dotIndex);
        }

        return pathAfterUpload;
    }

    public String extractVersion(String fileUrl) {
        if (fileUrl == null || fileUrl.isBlank()) {
            return null;
        }
        Matcher matcher = VERSION_PATTERN.matcher(fileUrl);
        if (matcher.find()) {
            return matcher.group(1);
        }
        return null;
    }

    public String extractFormat(String fileUrl) {
        if (fileUrl == null || fileUrl.isBlank()) {
            return null;
        }
        String cleanUrl = fileUrl;
        int queryIndex = cleanUrl.indexOf('?');
        if (queryIndex != -1) {
            cleanUrl = cleanUrl.substring(0, queryIndex);
        }
        int dotIndex = cleanUrl.lastIndexOf('.');
        if (dotIndex != -1 && dotIndex > cleanUrl.lastIndexOf('/')) {
            return cleanUrl.substring(dotIndex + 1);
        }
        return null;
    }

    public String extractResourceType(String fileUrl) {
        if (fileUrl == null || fileUrl.isBlank()) {
            return "image";
        }
        if (fileUrl.contains("/raw/")) {
            return "raw";
        }
        if (fileUrl.contains("/video/")) {
            return "video";
        }
        return "image";
    }
}
