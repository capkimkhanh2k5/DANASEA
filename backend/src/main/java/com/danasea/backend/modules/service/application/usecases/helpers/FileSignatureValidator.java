package com.danasea.backend.modules.service.application.usecases.helpers;

import com.danasea.backend.modules.service.domain.exceptions.InvalidFileTypeException;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Set;

public final class FileSignatureValidator {

    private static final int VIDEO_HEADER_BYTES = 16;
    private static final Set<String> AUDIO_ONLY_ISO_BRANDS = Set.of("M4A ", "M4B ", "M4P ", "M4R ");
    private static final Set<String> QUICKTIME_ATOM_TYPES = Set.of("moov", "mdat", "wide", "free", "skip", "pnot");

    private FileSignatureValidator() {
    }

    public static byte[] readAndValidate(
            MultipartFile file,
            Set<String> allowedContentTypes,
            long maxBytes) {
        String contentType = validateMetadata(file, allowedContentTypes, maxBytes);

        byte[] bytes;
        try {
            bytes = file.getBytes();
        } catch (IOException exception) {
            throw new IllegalArgumentException("Failed to read uploaded file", exception);
        }

        if (!signatureMatches(contentType, bytes)) {
            throw new InvalidFileTypeException("Uploaded file content does not match its declared type");
        }
        return bytes;
    }

    /**
     * Validates a video upload by inspecting only its leading magic bytes from the stream
     * so large video files are never materialized into a contiguous JVM heap byte[].
     */
    public static void validateVideoStream(
            MultipartFile file,
            Set<String> allowedContentTypes,
            long maxBytes) {
        String contentType = validateMetadata(file, allowedContentTypes, maxBytes);

        byte[] header;
        try (InputStream stream = file.getInputStream()) {
            header = stream.readNBytes(VIDEO_HEADER_BYTES);
        } catch (IOException exception) {
            throw new IllegalArgumentException("Failed to read uploaded video header", exception);
        }

        if (!signatureMatches(contentType, header)) {
            throw new InvalidFileTypeException("Uploaded file content does not match its declared type");
        }
    }

    private static String validateMetadata(
            MultipartFile file,
            Set<String> allowedContentTypes,
            long maxBytes) {
        if (file == null || file.isEmpty()) {
            throw new InvalidFileTypeException("Uploaded file must not be empty");
        }
        String contentType = file.getContentType();
        if (contentType == null || !allowedContentTypes.contains(contentType)) {
            throw new InvalidFileTypeException("Uploaded file type is not allowed");
        }
        if (file.getSize() > maxBytes) {
            throw new InvalidFileTypeException("Uploaded file exceeds the maximum allowed size");
        }
        return contentType;
    }

    private static boolean signatureMatches(String contentType, byte[] bytes) {
        return switch (contentType) {
            case "image/jpeg", "image/jpg" -> startsWith(bytes, new byte[] {(byte) 0xFF, (byte) 0xD8, (byte) 0xFF});
            case "image/png" -> startsWith(bytes,
                    new byte[] {(byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A});
            case "image/gif" -> startsWith(bytes, "GIF87a".getBytes(StandardCharsets.US_ASCII))
                    || startsWith(bytes, "GIF89a".getBytes(StandardCharsets.US_ASCII));
            case "image/webp" -> startsWith(bytes, "RIFF".getBytes(StandardCharsets.US_ASCII))
                    && bytes.length >= 12
                    && matchesAt(bytes, 8, "WEBP".getBytes(StandardCharsets.US_ASCII));
            case "video/mp4" -> isIsoVideoBox(bytes);
            case "video/quicktime" -> isIsoVideoBox(bytes) || hasQuickTimeTopLevelAtom(bytes);
            case "video/webm" -> startsWith(bytes, new byte[] {0x1A, 0x45, (byte) 0xDF, (byte) 0xA3});
            case "application/pdf" -> startsWith(bytes, "%PDF-".getBytes(StandardCharsets.US_ASCII));
            default -> false;
        };
    }

    private static boolean isIsoVideoBox(byte[] bytes) {
        return bytes.length >= 12
                && matchesAt(bytes, 4, "ftyp".getBytes(StandardCharsets.US_ASCII))
                && !isAudioOnlyIsoBrand(bytes);
    }

    private static boolean isAudioOnlyIsoBrand(byte[] bytes) {
        if (bytes.length < 12) {
            return false;
        }
        String majorBrand = new String(bytes, 8, 4, StandardCharsets.US_ASCII);
        return AUDIO_ONLY_ISO_BRANDS.contains(majorBrand);
    }

    private static boolean hasQuickTimeTopLevelAtom(byte[] bytes) {
        if (bytes.length < 8) {
            return false;
        }
        String atomType = new String(bytes, 4, 4, StandardCharsets.US_ASCII);
        return QUICKTIME_ATOM_TYPES.contains(atomType);
    }

    private static boolean startsWith(byte[] value, byte[] prefix) {
        return matchesAt(value, 0, prefix);
    }

    private static boolean matchesAt(byte[] value, int offset, byte[] expected) {
        if (value.length < offset + expected.length) {
            return false;
        }
        for (int index = 0; index < expected.length; index++) {
            if (value[offset + index] != expected[index]) {
                return false;
            }
        }
        return true;
    }
}
