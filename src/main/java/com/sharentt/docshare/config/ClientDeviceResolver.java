package com.sharentt.docshare.config;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.stereotype.Component;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.InetAddress;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Component
public class ClientDeviceResolver {

    private final Map<String, String> ipHostnameCache = new ConcurrentHashMap<>();

    private static final Pattern ANDROID_MODEL_PATTERN = Pattern.compile(
            "Android\\s+[0-9._]+;\\s*(?:[a-z]{2}(?:-[a-zA-Z]{2})?;\\s*)?([^;)]+?)(?:\\s+Build/|\\))",
            Pattern.CASE_INSENSITIVE
    );

    private static final Pattern PING_HOST_PATTERN = Pattern.compile(
            "Pinging\\s+([^\\s\\[]+)\\s+\\[",
            Pattern.CASE_INSENSITIVE
    );

    /**
     * Extract client IP address from request
     */
    public String resolveClientIp(HttpServletRequest request) {
        if (request == null) return "127.0.0.1";

        String xff = request.getHeader("X-Forwarded-For");
        if (xff != null && !xff.trim().isEmpty() && !"unknown".equalsIgnoreCase(xff.trim())) {
            return xff.split(",")[0].trim();
        }

        String xReal = request.getHeader("X-Real-IP");
        if (xReal != null && !xReal.trim().isEmpty() && !"unknown".equalsIgnoreCase(xReal.trim())) {
            return xReal.trim();
        }

        String remote = request.getRemoteAddr();
        if (remote == null || remote.isEmpty()) {
            return "127.0.0.1";
        }
        if ("0:0:0:0:0:0:0:1".equals(remote) || "::1".equals(remote)) {
            return "127.0.0.1";
        }
        return remote;
    }

    /**
     * Resolve a human-friendly Computer Name or Phone Name for the requesting client
     */
    public String resolveClientDeviceName(HttpServletRequest request, String clientHintModel) {
        String ip = resolveClientIp(request);
        String ua = request != null ? request.getHeader("User-Agent") : "";
        if (ua == null) ua = "";

        String headerModel = request != null ? request.getHeader("Sec-CH-UA-Model") : null;
        String modelHint = (clientHintModel != null && !clientHintModel.trim().isEmpty())
                ? clientHintModel.trim()
                : (headerModel != null ? headerModel.replace("\"", "").trim() : "");

        boolean isLocalhost = "127.0.0.1".equals(ip) || "localhost".equalsIgnoreCase(ip);

        // 1. Check if mobile / phone / tablet device first
        String mobileName = extractMobileDeviceName(ua, modelHint);
        if (mobileName != null) {
            return isLocalhost ? mobileName : mobileName + " (" + ip + ")";
        }

        // 2. If localhost (the server PC itself), get Windows COMPUTERNAME
        if (isLocalhost) {
            String compName = System.getenv("COMPUTERNAME");
            if (compName == null || compName.trim().isEmpty()) {
                try {
                    compName = InetAddress.getLocalHost().getHostName();
                } catch (Exception ignored) {}
            }
            String osDevice = extractDesktopOsName(ua);
            if (compName != null && !compName.trim().isEmpty()) {
                try {
                    String lanIp = InetAddress.getLocalHost().getHostAddress();
                    if (lanIp != null && !lanIp.equals("127.0.0.1")) {
                        return compName.trim() + " (" + lanIp + ")";
                    }
                } catch (Exception ignored) {}
                return compName.trim() + " (Host PC)";
            }
            return osDevice + " (Host PC)";
        }

        // 3. Remote PC on LAN: try resolving computer hostname from IP (cached)
        String resolvedHostname = resolveHostnameFromIp(ip);
        if (resolvedHostname != null && !resolvedHostname.isEmpty() && !resolvedHostname.equalsIgnoreCase(ip)) {
            return resolvedHostname + " (" + ip + ")";
        }

        // 4. Fallback to Desktop OS + IP
        String desktopOs = extractDesktopOsName(ua);
        return desktopOs + " (" + ip + ")";
    }

    private String extractMobileDeviceName(String ua, String modelHint) {
        String lowerUa = ua.toLowerCase(Locale.ROOT);

        if (lowerUa.contains("iphone")) {
            return "iPhone";
        }
        if (lowerUa.contains("ipad")) {
            return "iPad";
        }
        if (lowerUa.contains("android")) {
            if (modelHint != null && !modelHint.isEmpty() && !"k".equalsIgnoreCase(modelHint)) {
                return prettifyMobileModel(modelHint);
            }
            Matcher m = ANDROID_MODEL_PATTERN.matcher(ua);
            if (m.find()) {
                String rawModel = m.group(1).trim();
                // Android 10+ User-Agent reduction uses single letter "K"
                if (!rawModel.isEmpty() && !"k".equalsIgnoreCase(rawModel) && !rawModel.equalsIgnoreCase("wv")) {
                    return prettifyMobileModel(rawModel);
                }
            }
            return "HP Android";
        }
        return null;
    }

    private String prettifyMobileModel(String rawModel) {
        String clean = rawModel.replaceAll("^\"|\"$", "").trim();
        String upper = clean.toUpperCase(Locale.ROOT);
        if (upper.startsWith("SM-") || upper.startsWith("GT-")) {
            return "Samsung " + clean;
        }
        if (upper.startsWith("RMX")) {
            return "Realme " + clean;
        }
        if (upper.startsWith("CPH")) {
            return "OPPO " + clean;
        }
        if (upper.startsWith("V2") && upper.length() <= 8) {
            return "Vivo " + clean;
        }
        if (upper.startsWith("M20") || upper.startsWith("M21") || upper.startsWith("220") || upper.startsWith("230") || upper.startsWith("240")) {
            return "Xiaomi " + clean;
        }
        return clean;
    }

    private String extractDesktopOsName(String ua) {
        String lower = ua.toLowerCase(Locale.ROOT);
        if (lower.contains("macintosh") || lower.contains("mac os x")) {
            return "MacBook/Mac";
        }
        if (lower.contains("windows")) {
            return "PC Windows";
        }
        if (lower.contains("linux")) {
            return "PC Linux";
        }
        return "Perangkat";
    }

    private String resolveHostnameFromIp(String ip) {
        return ipHostnameCache.computeIfAbsent(ip, this::lookupHostnameInternal);
    }

    private String lookupHostnameInternal(String ip) {
        // Attempt 1: Fast Java InetAddress reverse lookup
        try {
            InetAddress addr = InetAddress.getByName(ip);
            String host = addr.getHostName();
            if (host != null && !host.equals(ip)) {
                return stripDomainSuffix(host);
            }
        } catch (Exception ignored) {}

        // Attempt 2: Fast Windows ping -a (NetBIOS / LLMNR / mDNS name resolution on LAN)
        try {
            Process proc = new ProcessBuilder("ping", "-a", "-n", "1", "-w", "200", ip)
                    .redirectErrorStream(true)
                    .start();
            boolean finished = proc.waitFor(600, TimeUnit.MILLISECONDS);
            if (!finished) {
                proc.destroyForcibly();
            } else {
                try (BufferedReader reader = new BufferedReader(new InputStreamReader(proc.getInputStream()))) {
                    String line;
                    while ((line = reader.readLine()) != null) {
                        Matcher m = PING_HOST_PATTERN.matcher(line);
                        if (m.find()) {
                            String candidate = m.group(1).trim();
                            if (!candidate.equalsIgnoreCase(ip)) {
                                return stripDomainSuffix(candidate);
                            }
                        }
                    }
                }
            }
        } catch (Exception ignored) {}

        // Attempt 3: nbtstat -A <ip> for Windows NetBIOS computer name
        try {
            Process proc = new ProcessBuilder("nbtstat", "-A", ip)
                    .redirectErrorStream(true)
                    .start();
            boolean finished = proc.waitFor(600, TimeUnit.MILLISECONDS);
            if (!finished) {
                proc.destroyForcibly();
            } else {
                try (BufferedReader reader = new BufferedReader(new InputStreamReader(proc.getInputStream()))) {
                    String line;
                    while ((line = reader.readLine()) != null) {
                        if (line.contains("<00>") && line.toUpperCase(Locale.ROOT).contains("UNIQUE")) {
                            String[] parts = line.trim().split("\\s+");
                            if (parts.length > 0 && !parts[0].isEmpty()) {
                                return parts[0].trim();
                            }
                        }
                    }
                }
            }
        } catch (Exception ignored) {}

        return ip;
    }

    private String stripDomainSuffix(String host) {
        if (host == null) return "";
        int dot = host.indexOf('.');
        if (dot > 0 && !host.matches("^[0-9.]+$")) {
            return host.substring(0, dot);
        }
        return host;
    }
}
