package com.sharentt.docshare.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Glue for the self-hosted ONLYOFFICE Document Server (real-time co-editing of xlsx/docx/pptx).
 *
 * Settings come from C:\Share\onlyoffice.properties (kept out of git because it holds the JWT secret):
 *   onlyoffice.jwt-secret  same value as JWT_SECRET of the Document Server; empty = feature disabled
 *   onlyoffice.public-url  Document Server URL as the browser sees it; empty = same host as this app, port 8081
 *   onlyoffice.app-url     this app's URL as the Document Server sees it (Docker: http://host.docker.internal:8080)
 */
@Service
public class OnlyOfficeService {

    /** Formats ONLYOFFICE can edit and save back in the same format. */
    private static final Set<String> EDITABLE = Set.of("xlsx", "docx", "pptx", "csv", "txt");

    private static final Map<String, String> DOCUMENT_TYPES = new HashMap<>();
    static {
        for (String e : List.of("xlsx", "xls", "xlsm", "xltx", "ods", "csv")) DOCUMENT_TYPES.put(e, "cell");
        for (String e : List.of("docx", "doc", "docm", "dotx", "odt", "rtf", "txt")) DOCUMENT_TYPES.put(e, "word");
        for (String e : List.of("pptx", "ppt", "pptm", "potx", "odp")) DOCUMENT_TYPES.put(e, "slide");
        DOCUMENT_TYPES.put("pdf", "pdf");
    }

    private final ObjectMapper mapper = new ObjectMapper();

    /** Canonical file path (lower case) -> document key shared by everyone editing that file right now. */
    private final Map<String, String> activeKeys = new ConcurrentHashMap<>();

    /** ONLYOFFICE user id -> display name, so callback users can be written to the activity log by name. */
    private final Map<String, String> userNames = new ConcurrentHashMap<>();

    @Value("${onlyoffice.jwt-secret:}")
    private String jwtSecret;

    @Value("${onlyoffice.public-url:}")
    private String publicUrl;

    @Value("${onlyoffice.app-url:http://host.docker.internal:8080}")
    private String appUrl;

    @Value("${onlyoffice.lang:en}")
    private String lang;

    public boolean isEnabled() {
        return jwtSecret != null && !jwtSecret.isBlank();
    }

    public String getPublicUrl() {
        return trimSlash(publicUrl);
    }

    public String getAppUrl() {
        return trimSlash(appUrl);
    }

    public String getLang() {
        return lang;
    }

    public static String extensionOf(String filename) {
        int dot = filename.lastIndexOf('.');
        return dot < 0 ? "" : filename.substring(dot + 1).toLowerCase(Locale.ROOT);
    }

    public String documentType(String ext) {
        return DOCUMENT_TYPES.get(ext);
    }

    public boolean isEditable(String ext) {
        return EDITABLE.contains(ext);
    }

    /**
     * Everyone who opens the same file while a session is active must get the same key, otherwise they
     * end up in separate sessions. The key is released when the Document Server reports the session closed.
     */
    public String keyFor(File file) {
        return activeKeys.computeIfAbsent(pathKey(file), k -> {
            String seed = k + "|" + file.lastModified() + "|" + file.length() + "|" + System.nanoTime();
            return sha256Hex(seed).substring(0, 32);
        });
    }

    /** Session closed: the next open starts a fresh session on the saved file. */
    public void releaseKey(File file, String key) {
        activeKeys.remove(pathKey(file), key);
    }

    public String userIdFor(String name) {
        String id = "u" + sha256Hex(name.toLowerCase(Locale.ROOT)).substring(0, 16);
        userNames.put(id, name);
        return id;
    }

    public String userNameFor(String id) {
        return userNames.getOrDefault(id, id);
    }

    /** Signature that lets the Document Server (and only it) fetch / save one specific file. */
    public String signPath(File file) {
        return hmacHex(pathKey(file));
    }

    public boolean verifyPathSignature(File file, String signature) {
        if (!isEnabled() || signature == null) return false;
        return MessageDigest.isEqual(signPath(file).getBytes(StandardCharsets.UTF_8),
                signature.getBytes(StandardCharsets.UTF_8));
    }

    /** HS256 JWT over the given payload, as the Document Server expects. */
    public String createJwt(Map<String, Object> payload) {
        try {
            Base64.Encoder enc = Base64.getUrlEncoder().withoutPadding();
            String header = enc.encodeToString("{\"alg\":\"HS256\",\"typ\":\"JWT\"}".getBytes(StandardCharsets.UTF_8));
            String body = enc.encodeToString(mapper.writeValueAsBytes(payload));
            String signature = enc.encodeToString(hmac((header + "." + body).getBytes(StandardCharsets.UTF_8)));
            return header + "." + body + "." + signature;
        } catch (Exception e) {
            throw new IllegalStateException("Gagal membuat token ONLYOFFICE", e);
        }
    }

    /** Returns true if the token was signed with our secret. */
    public boolean verifyJwt(String token) {
        if (!isEnabled() || token == null) return false;
        String[] parts = token.split("\\.");
        if (parts.length != 3) return false;
        byte[] expected = hmac((parts[0] + "." + parts[1]).getBytes(StandardCharsets.UTF_8));
        try {
            return MessageDigest.isEqual(expected, Base64.getUrlDecoder().decode(parts[2]));
        } catch (IllegalArgumentException e) {
            return false;
        }
    }

    private static String pathKey(File file) {
        try {
            return file.getCanonicalPath().toLowerCase(Locale.ROOT);
        } catch (Exception e) {
            return file.getAbsolutePath().toLowerCase(Locale.ROOT);
        }
    }

    private byte[] hmac(byte[] data) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(jwtSecret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            return mac.doFinal(data);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private String hmacHex(String data) {
        return HexFormat.of().formatHex(hmac(data.getBytes(StandardCharsets.UTF_8)));
    }

    private static String sha256Hex(String s) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private static String trimSlash(String s) {
        if (s == null) return "";
        String t = s.trim();
        while (t.endsWith("/")) t = t.substring(0, t.length() - 1);
        return t;
    }
}
