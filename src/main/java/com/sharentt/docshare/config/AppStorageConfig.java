package com.sharentt.docshare.config;

import org.springframework.stereotype.Component;

import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.Properties;

@Component
public class AppStorageConfig {

    private static final String DEFAULT_STORAGE_PATH = "C:\\Share\\Shared";
    private static final String DEFAULT_ALLOWED_BASE = "C:\\Share\\Shared";
    private static final String DEFAULT_VIRTUAL_PREFIX = "/Shared";

    private long lastConfigModified = -1;
    private String cachedDefaultPath = DEFAULT_STORAGE_PATH;
    private String cachedAllowedBase = DEFAULT_ALLOWED_BASE;
    private String cachedVirtualPrefix = DEFAULT_VIRTUAL_PREFIX;

    public AppStorageConfig() {
        reloadIfModified();
    }

    public synchronized void reloadIfModified() {
        File[] candidateFiles = new File[] {
            new File("config.properties"),
            new File("C:\\Share\\config.properties"),
            new File("../config.properties")
        };

        File configFile = null;
        for (File f : candidateFiles) {
            if (f.exists() && f.isFile()) {
                configFile = f;
                break;
            }
        }

        if (configFile != null) {
            long mtime = configFile.lastModified();
            if (mtime != lastConfigModified) {
                lastConfigModified = mtime;
                Properties props = new Properties();
                try (InputStream in = new FileInputStream(configFile);
                     InputStreamReader reader = new InputStreamReader(in, StandardCharsets.UTF_8)) {
                    props.load(reader);
                    applyProperties(props);
                } catch (Exception e) {
                    System.err.println("Warning: Gagal membaca config.properties: " + e.getMessage());
                }
            }
        } else {
            try (InputStream in = getClass().getClassLoader().getResourceAsStream("config.properties")) {
                if (in != null) {
                    Properties props = new Properties();
                    props.load(in);
                    applyProperties(props);
                }
            } catch (Exception ignored) {}
        }

        // Ensure default storage directory exists on disk
        try {
            File dir = new File(cachedDefaultPath);
            if (!dir.exists()) {
                dir.mkdirs();
            }
        } catch (Exception ignored) {}
    }

    private void applyProperties(Properties props) {
        String pDefault = props.getProperty("app.storage.default-path");
        if (pDefault != null && !pDefault.trim().isEmpty()) {
            cachedDefaultPath = normalizePath(pDefault.trim());
        }

        String pAllowed = props.getProperty("app.storage.allowed-base-path");
        if (pAllowed != null && !pAllowed.trim().isEmpty()) {
            cachedAllowedBase = normalizePath(pAllowed.trim());
        } else {
            cachedAllowedBase = cachedDefaultPath;
        }

        String pPrefix = props.getProperty("app.storage.virtual-prefix");
        if (pPrefix != null && !pPrefix.trim().isEmpty()) {
            String clean = pPrefix.trim().replace('\\', '/');
            if (!clean.startsWith("/")) clean = "/" + clean;
            if (clean.endsWith("/") && clean.length() > 1) clean = clean.substring(0, clean.length() - 1);
            cachedVirtualPrefix = clean;
        }
    }

    public static String normalizePath(String raw) {
        if (raw == null) return "";
        String p = raw.trim().replace('/', '\\');
        while (p.endsWith("\\") && p.length() > 3) {
            p = p.substring(0, p.length() - 1);
        }
        return p;
    }

    public String getDefaultPath() {
        reloadIfModified();
        return cachedDefaultPath;
    }

    public String getAllowedBasePath() {
        reloadIfModified();
        return cachedAllowedBase;
    }

    public String getVirtualPrefix() {
        reloadIfModified();
        return cachedVirtualPrefix;
    }

    public boolean isWithinAllowedBase(String physicalPath) {
        if (physicalPath == null || physicalPath.trim().isEmpty()) return false;
        try {
            String canonicalTarget = new File(physicalPath).getCanonicalPath();
            String canonicalDefault = new File(getDefaultPath()).getCanonicalPath();
            String targetLower = canonicalTarget.toLowerCase();
            String defaultLower = canonicalDefault.toLowerCase();

            return targetLower.equals(defaultLower) || targetLower.startsWith(defaultLower + "\\");
        } catch (Exception e) {
            return false;
        }
    }

    /**
     * Strictly checks that folder creation is ONLY allowed under /Shared (e.g. /Shared/SubFolder)
     * and never via drive paths like C:/, C:/Software, etc.
     */
    public boolean isAllowedForCreation(String rawInputPath, String physicalPath) {
        if (rawInputPath == null || rawInputPath.trim().isEmpty()) {
            return false;
        }
        String cleanRaw = rawInputPath.trim().replace('\\', '/');
        String prefix = getVirtualPrefix(); // "/Shared"

        // Block any Windows drive letter (e.g. C:/, D:/), UNC path (//), or parent traversal (..)
        if (cleanRaw.contains("://") || (cleanRaw.length() >= 2 && cleanRaw.charAt(1) == ':')
                || cleanRaw.startsWith("//") || cleanRaw.contains("..")) {
            return false;
        }

        boolean startsWithShared = cleanRaw.equalsIgnoreCase(prefix)
                || cleanRaw.toLowerCase().startsWith(prefix.toLowerCase() + "/");

        if (!startsWithShared) {
            return false;
        }

        return isWithinAllowedBase(physicalPath);
    }

    public String maskPath(String physicalPath) {
        if (physicalPath == null || physicalPath.trim().isEmpty()) {
            return getVirtualPrefix();
        }
        String normalized = normalizePath(physicalPath);
        String defaultPath = getDefaultPath();
        String prefix = getVirtualPrefix();

        if (normalized.equalsIgnoreCase(defaultPath)) {
            return prefix;
        }

        if (normalized.toLowerCase().startsWith(defaultPath.toLowerCase() + "\\")) {
            String sub = normalized.substring(defaultPath.length());
            return prefix + sub.replace('\\', '/');
        }

        // Backward compatibility for C:\xampp\htdocs
        if (normalized.toLowerCase().startsWith("c:\\xampp\\htdocs")) {
            String sub = normalized.substring("c:\\xampp\\htdocs".length()).replace('\\', '/');
            return sub.isEmpty() ? "/" : sub;
        }

        return physicalPath;
    }

    public String unmaskPath(String inputPath) {
        String defaultPath = getDefaultPath();
        String prefix = getVirtualPrefix();

        if (inputPath == null || inputPath.trim().isEmpty()) {
            return defaultPath;
        }

        String trimmed = inputPath.trim();
        String forwardTrimmed = trimmed.replace('\\', '/');

        if (forwardTrimmed.equalsIgnoreCase(prefix) || forwardTrimmed.equals("/") || forwardTrimmed.equalsIgnoreCase("/Upload")) {
            return defaultPath;
        }

        if (forwardTrimmed.toLowerCase().startsWith(prefix.toLowerCase() + "/")) {
            String remainder = trimmed.substring(prefix.length() + 1).replace('/', '\\');
            return defaultPath + "\\" + remainder;
        }

        // Support backward compatibility for /Upload/xxx
        if (forwardTrimmed.toLowerCase().startsWith("/upload/")) {
            String remainder = trimmed.substring("/upload/".length()).replace('/', '\\');
            return defaultPath + "\\" + remainder;
        }

        // Check if Windows absolute path (e.g. C:\...)
        if (trimmed.length() >= 2 && (trimmed.charAt(1) == ':' || trimmed.startsWith("\\\\"))) {
            return trimmed.replace('/', '\\');
        }

        // Relative path
        String clean = trimmed.replaceAll("^[/\\\\]+", "").replace('/', '\\');
        return defaultPath + "\\" + clean;
    }
}
