package com.danasea.backend.modules.service.application.ports;

import java.nio.file.Path;

public interface FileStoragePort {

    /**
     * Signed direct-upload parameters returned to clients for browser-to-Cloudinary video uploads.
     */
    record VideoUploadSignature(
            String cloudName,
            String apiKey,
            long timestamp,
            String folder,
            String eager,
            boolean eagerAsync,
            String allowedFormats,
            String signature,
            String uploadUrl
    ) {
    }

    /**
     * Uploads file data to remote storage.
     *
     * @param fileData the raw byte array of the file
     * @param originalFilename the original filename
     * @param folder the target storage folder/path
     * @return secure URL of the uploaded file
     */
    String uploadFile(byte[] fileData, String originalFilename, String folder);

    /**
     * Streams a temporary video file on disk to remote storage using chunked upload and eager transcoding.
     */
    default String uploadVideo(Path videoFile, String originalFilename, String folder) {
        throw new UnsupportedOperationException("Streaming video upload is not supported");
    }

    /**
     * Generates a short-lived signed upload payload so browsers can upload videos directly to Cloudinary.
     */
    default VideoUploadSignature createSignedVideoUpload(String folder) {
        throw new UnsupportedOperationException("Direct signed video upload is not supported");
    }

    /**
     * Verifies Cloudinary's upload response signature and authoritative remote resource metadata
     * (resource type, format, size within limit, version), returning the canonical CDN URL.
     */
    default java.util.Optional<String> verifyAndResolveUploadedVideo(
            String publicId,
            String version,
            String signature,
            String expectedFolder,
            long maxBytes) {
        return java.util.Optional.empty();
    }

    /**
     * Deletes a file from remote storage by its URL or identifier.
     *
     * @param fileUrl the URL or public ID of the file to delete
     */
    void deleteFile(String fileUrl);

    /**
     * Generates a signed or deliverable URL for accessing stored files.
     * For authenticated assets, returns an expiring delivery URL.
     *
     * @param fileUrl the stored canonical file URL
     * @return expiring delivery URL or original URL
     */
    default String generateDeliveryUrl(String fileUrl) {
        return generateDeliveryUrl(fileUrl, 300);
    }

    /**
     * Generates an expiring delivery URL with explicit TTL.
     *
     * @param fileUrl the stored canonical file URL
     * @param expirySeconds the TTL in seconds
     * @return expiring delivery URL or original URL
     */
    default String generateDeliveryUrl(String fileUrl, int expirySeconds) {
        return fileUrl;
    }
}
