package com.danasea.backend.modules.communication.infrastructure.email;

import java.awt.BasicStroke;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.geom.Ellipse2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Collections;
import java.util.EnumMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.ImageOutputStream;

import org.springframework.core.io.ByteArrayResource;
import org.springframework.core.io.ClassPathResource;
import org.springframework.mail.javamail.MimeMessageHelper;

import com.danasea.backend.modules.communication.application.email.EmailInlineAsset;
import com.google.zxing.BarcodeFormat;
import com.google.zxing.EncodeHintType;
import com.google.zxing.WriterException;
import com.google.zxing.common.BitMatrix;
import com.google.zxing.qrcode.QRCodeWriter;
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel;

import jakarta.mail.MessagingException;
import lombok.extern.slf4j.Slf4j;

/**
 * Generates and attaches inline CID image assets (brand logo, ZXing QR PNG,
 * and bounded/disk-cached static map JPEG previews) for Gmail-compatible emails.
 */
@Slf4j
public final class EmailInlineAssetHelper {

    public static final String CID_LOGO = "danasea-logo";
    public static final String CID_QR = "danasea-qr";

    private static final String LOGO_RESOURCE_PATH = "email/danasea-logo-sm.png";
    private static final int QR_SIZE_PX = 240;
    private static final int QR_QUIET_ZONE_MODULES = 3;

    private static final int MAP_WIDTH = 560;
    private static final int MAP_HEIGHT = 180;
    private static final int MAP_ZOOM = 15;
    private static final int MAX_MAP_CACHE_ENTRIES = 64;
    private static final int TILE_CONNECT_TIMEOUT_MS = 1500;
    private static final int TILE_READ_TIMEOUT_MS = 2000;
    private static final String OSM_USER_AGENT = "DANASEA-Backend/1.0 (+https://danasea.vn; support@danasea.vn)";

    private static final Pattern MAP_CID_PATTERN =
            Pattern.compile("cid:(danasea-map-(-?\\d+(?:\\.\\d+)?)_(-?\\d+(?:\\.\\d+)?))");

    private static final Path MAP_DISK_CACHE_DIR =
            Path.of(System.getProperty("java.io.tmpdir"), "danasea-email-maps");

    private static final Map<String, byte[]> MAP_MEMORY_CACHE = Collections.synchronizedMap(
            new LinkedHashMap<>(MAX_MAP_CACHE_ENTRIES, 0.75f, true) {
                @Override
                protected boolean removeEldestEntry(Map.Entry<String, byte[]> eldest) {
                    return size() > MAX_MAP_CACHE_ENTRIES;
                }
            }
    );

    private EmailInlineAssetHelper() {
    }

    /**
     * Renders a crisp QR code PNG directly in memory from the signed check-in payload.
     */
    public static EmailInlineAsset renderQrPng(String qrPayload) {
        if (qrPayload == null || qrPayload.isBlank()) {
            throw new IllegalArgumentException("qrPayload must not be null or blank");
        }
        try {
            Map<EncodeHintType, Object> hints = new EnumMap<>(EncodeHintType.class);
            hints.put(EncodeHintType.CHARACTER_SET, "UTF-8");
            hints.put(EncodeHintType.ERROR_CORRECTION, ErrorCorrectionLevel.M);
            hints.put(EncodeHintType.MARGIN, QR_QUIET_ZONE_MODULES);

            BitMatrix matrix = new QRCodeWriter().encode(
                    qrPayload, BarcodeFormat.QR_CODE, QR_SIZE_PX, QR_SIZE_PX, hints);

            int width = matrix.getWidth();
            int height = matrix.getHeight();
            BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
            int dark = new Color(17, 24, 39).getRGB();
            int white = Color.WHITE.getRGB();

            for (int y = 0; y < height; y++) {
                for (int x = 0; x < width; x++) {
                    image.setRGB(x, y, matrix.get(x, y) ? dark : white);
                }
            }
            byte[] png = toPngBytes(image);
            return new EmailInlineAsset(CID_QR, "image/png", png);
        } catch (WriterException e) {
            throw new IllegalStateException("Failed to generate QR code PNG", e);
        }
    }

    /**
     * Computes deterministic CID for rounded coordinates (4 decimal places).
     */
    public static String mapCid(double lat, double lng) {
        return String.format(Locale.ROOT, "danasea-map-%.4f_%.4f", lat, lng);
    }

    /**
     * Resolves a lightweight static map JPEG for the given coordinates if tiles are reachable
     * or cached; returns empty when coordinates are missing/zero or tile servers are unreachable.
     */
    public static Optional<EmailInlineAsset> resolveMapAssetIfAvailable(Double lat, Double lng) {
        if (!isValidCoordinate(lat, lng)) {
            return Optional.empty();
        }
        double roundedLat = round4(lat);
        double roundedLng = round4(lng);
        String cid = mapCid(roundedLat, roundedLng);
        byte[] bytes = getOrRenderStaticMapJpeg(roundedLat, roundedLng, cid);
        if (bytes == null || bytes.length == 0) {
            return Optional.empty();
        }
        return Optional.of(new EmailInlineAsset(cid, "image/jpeg", bytes));
    }

    public static void attachInlineAssets(MimeMessageHelper helper, String htmlBody) throws MessagingException {
        attachInlineAssets(helper, htmlBody, Map.of());
    }

    public static void attachInlineAssets(
            MimeMessageHelper helper,
            String htmlBody,
            Map<String, EmailInlineAsset> explicitAssets
    ) throws MessagingException {
        if (htmlBody == null || htmlBody.isBlank()) {
            return;
        }

        Set<String> attached = new HashSet<>();

        if (explicitAssets != null) {
            for (EmailInlineAsset asset : explicitAssets.values()) {
                if (asset != null && asset.bytes().length > 0
                        && htmlBody.contains("cid:" + asset.contentId())
                        && attached.add(asset.contentId())) {
                    helper.addInline(asset.contentId(), new ByteArrayResource(asset.bytes()), asset.contentType());
                }
            }
        }

        if (htmlBody.contains("cid:" + CID_LOGO) && attached.add(CID_LOGO)) {
            ClassPathResource logoResource = new ClassPathResource(LOGO_RESOURCE_PATH);
            if (logoResource.exists()) {
                helper.addInline(CID_LOGO, logoResource, "image/png");
            }
        }

        Matcher mapMatcher = MAP_CID_PATTERN.matcher(htmlBody);
        while (mapMatcher.find()) {
            String fullCid = mapMatcher.group(1);
            if (!attached.add(fullCid)) {
                continue;
            }
            try {
                double lat = Double.parseDouble(mapMatcher.group(2));
                double lng = Double.parseDouble(mapMatcher.group(3));
                byte[] mapBytes = getOrRenderStaticMapJpeg(round4(lat), round4(lng), fullCid);
                if (mapBytes != null && mapBytes.length > 0) {
                    helper.addInline(fullCid, new ByteArrayResource(mapBytes), "image/jpeg");
                }
            } catch (Exception e) {
                log.debug("Skipping unresolvable map CID {}", fullCid, e);
            }
        }
    }

    private static boolean isValidCoordinate(Double lat, Double lng) {
        if (lat == null || lng == null) {
            return false;
        }
        if (Double.isNaN(lat) || Double.isInfinite(lat) || Double.isNaN(lng) || Double.isInfinite(lng)) {
            return false;
        }
        return (Math.abs(lat) > 0.0001 || Math.abs(lng) > 0.0001)
                && lat >= -85.0 && lat <= 85.0 && lng >= -180.0 && lng <= 180.0;
    }

    private static double round4(double value) {
        return Math.round(value * 10000.0) / 10000.0;
    }

    private static byte[] getOrRenderStaticMapJpeg(double lat, double lng, String cacheKey) {
        byte[] cached = MAP_MEMORY_CACHE.get(cacheKey);
        if (cached != null) {
            return cached;
        }

        Path diskPath = MAP_DISK_CACHE_DIR.resolve(cacheKey + ".jpg");
        try {
            if (Files.isRegularFile(diskPath) && Files.size(diskPath) > 0) {
                byte[] diskBytes = Files.readAllBytes(diskPath);
                MAP_MEMORY_CACHE.put(cacheKey, diskBytes);
                return diskBytes;
            }
        } catch (Exception ignored) {
        }

        byte[] rendered = renderStaticMapJpeg(lat, lng);
        if (rendered.length > 0) {
            MAP_MEMORY_CACHE.put(cacheKey, rendered);
            try {
                Files.createDirectories(MAP_DISK_CACHE_DIR);
                Files.write(diskPath, rendered);
            } catch (Exception ignored) {
            }
        }
        return rendered;
    }

    private static byte[] renderStaticMapJpeg(double lat, double lng) {
        BufferedImage canvas = new BufferedImage(MAP_WIDTH, MAP_HEIGHT, BufferedImage.TYPE_INT_RGB);
        Graphics2D g2 = canvas.createGraphics();
        g2.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
        g2.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);

        boolean tilesLoaded = drawMapTiles(g2, lat, lng, MAP_ZOOM, MAP_WIDTH, MAP_HEIGHT);
        if (!tilesLoaded) {
            g2.dispose();
            return new byte[0];
        }

        drawMinimalTealPin(g2, MAP_WIDTH / 2, MAP_HEIGHT / 2);
        g2.dispose();
        return toJpegBytes(canvas, 0.85f);
    }

    private static void drawMinimalTealPin(Graphics2D g2, int cx, int cy) {
        // Subtle coastal teal halo
        g2.setColor(new Color(0, 100, 111, 46));
        g2.fill(new Ellipse2D.Double(cx - 21, cy - 21, 42, 42));
        g2.setColor(new Color(0, 100, 111, 90));
        g2.setStroke(new BasicStroke(1.2f));
        g2.draw(new Ellipse2D.Double(cx - 21, cy - 21, 42, 42));

        // Soft drop shadow
        g2.setColor(new Color(23, 29, 30, 56));
        g2.fill(new Ellipse2D.Double(cx - 10, cy - 8, 20, 20));

        // Crisp white ring + DANASEA primary #00646f core
        g2.setColor(Color.WHITE);
        g2.fill(new Ellipse2D.Double(cx - 10, cy - 10, 20, 20));
        g2.setColor(new Color(0, 100, 111));
        g2.fill(new Ellipse2D.Double(cx - 6.5, cy - 6.5, 13, 13));
    }

    private static boolean drawMapTiles(Graphics2D g2, double lat, double lng, int zoom, int width, int height) {
        return drawTilesFromProvider(g2, lat, lng, zoom, width, height, true)
                || drawTilesFromProvider(g2, lat, lng, zoom, width, height, false);
    }

    private static boolean drawTilesFromProvider(
            Graphics2D g2,
            double lat,
            double lng,
            int zoom,
            int width,
            int height,
            boolean usePrimaryGoogle
    ) {
        try {
            double n = Math.pow(2.0, zoom);
            double exactTileX = (lng + 180.0) / 360.0 * n;
            double latRad = Math.toRadians(lat);
            double exactTileY = (1.0 - Math.log(Math.tan(latRad) + 1.0 / Math.cos(latRad)) / Math.PI) / 2.0 * n;

            int centerTileX = (int) Math.floor(exactTileX);
            int centerTileY = (int) Math.floor(exactTileY);

            int offsetX = (int) Math.round((exactTileX - centerTileX) * 256.0);
            int offsetY = (int) Math.round((exactTileY - centerTileY) * 256.0);

            int startScreenX = (width / 2) - offsetX;
            int startScreenY = (height / 2) - offsetY;

            boolean anySuccess = false;
            for (int dx = -1; dx <= 1; dx++) {
                for (int dy = -1; dy <= 1; dy++) {
                    int drawX = startScreenX + dx * 256;
                    int drawY = startScreenY + dy * 256;
                    if (drawX + 256 <= 0 || drawX >= width || drawY + 256 <= 0 || drawY >= height) {
                        continue;
                    }
                    int tx = centerTileX + dx;
                    int ty = centerTileY + dy;
                    BufferedImage tile = fetchTile(zoom, tx, ty, usePrimaryGoogle);
                    if (tile == null) {
                        // Fail fast on unreachable provider rather than waiting for all remaining tiles.
                        return false;
                    }
                    g2.drawImage(tile, drawX, drawY, null);
                    anySuccess = true;
                }
            }
            return anySuccess;
        } catch (Exception e) {
            return false;
        }
    }

    private static BufferedImage fetchTile(int z, int x, int y, boolean usePrimaryGoogle) {
        String url = usePrimaryGoogle
                ? "https://mt1.google.com/vt/lyrs=m&x=" + x + "&y=" + y + "&z=" + z + "&hl=vi"
                : "https://tile.openstreetmap.org/" + z + "/" + x + "/" + y + ".png";
        String userAgent = usePrimaryGoogle
                ? "Mozilla/5.0 (compatible; DANASEA/1.0)"
                : OSM_USER_AGENT;
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) URI.create(url).toURL().openConnection();
            conn.setRequestProperty("User-Agent", userAgent);
            conn.setConnectTimeout(TILE_CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(TILE_READ_TIMEOUT_MS);
            if (conn.getResponseCode() == 200) {
                try (InputStream is = conn.getInputStream()) {
                    return ImageIO.read(is);
                }
            }
        } catch (Exception ignored) {
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
        return null;
    }

    private static byte[] toPngBytes(BufferedImage img) {
        try (ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
            ImageIO.write(img, "png", baos);
            return baos.toByteArray();
        } catch (Exception e) {
            return new byte[0];
        }
    }

    private static byte[] toJpegBytes(BufferedImage img, float quality) {
        try (ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
            Iterator<ImageWriter> writers = ImageIO.getImageWritersByFormatName("jpeg");
            if (!writers.hasNext()) {
                ImageIO.write(img, "jpg", baos);
                return baos.toByteArray();
            }
            ImageWriter writer = writers.next();
            try (ImageOutputStream ios = ImageIO.createImageOutputStream(baos)) {
                writer.setOutput(ios);
                ImageWriteParam param = writer.getDefaultWriteParam();
                if (param.canWriteCompressed()) {
                    param.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
                    param.setCompressionQuality(quality);
                }
                writer.write(null, new IIOImage(img, null, null), param);
            } finally {
                writer.dispose();
            }
            return baos.toByteArray();
        } catch (Exception e) {
            return new byte[0];
        }
    }
}
