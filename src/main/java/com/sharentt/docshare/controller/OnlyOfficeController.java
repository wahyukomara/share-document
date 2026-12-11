package com.sharentt.docshare.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sharentt.docshare.config.AppStorageConfig;
import com.sharentt.docshare.config.ClientDeviceResolver;
import com.sharentt.docshare.service.ActivityLogService;
import com.sharentt.docshare.service.OnlyOfficeService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.io.File;
import java.io.InputStream;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.Duration;
import java.util.*;

/**
 * Online editing / co-editing through ONLYOFFICE Document Server.
 *
 * Browser:          GET  /api/office/status, GET /api/office/config
 * Document Server:  GET  /api/office/file      (fetch the file to edit)
 *                   POST /api/office/callback  (session events + saved file)
 * The two Document Server endpoints are protected by an HMAC signature of the file path.
 */
@RestController
@RequestMapping("/api/office")
public class OnlyOfficeController {

    @Autowired
    private OnlyOfficeService office;

    @Autowired
    private AppStorageConfig storageConfig;

    @Autowired
    private ClientDeviceResolver deviceResolver;

    @Autowired
    private ActivityLogService activityLog;

    private final ObjectMapper mapper = new ObjectMapper();
    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(15))
            .followRedirects(HttpClient.Redirect.NORMAL)
            .build();

    @GetMapping("/status")
    public Map<String, Object> status() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("enabled", office.isEnabled());
        m.put("doc_server_url", office.getPublicUrl());
        return m;
    }

    /** Editor configuration for one file, signed with the shared JWT secret. */
    @GetMapping("/config")
    public ResponseEntity<Map<String, Object>> config(
            @RequestParam("target_path") String rawPath,
            @RequestParam("filename") String filename,
            @RequestParam(value = "user", required = false) String userName,
            @RequestParam(value = "mode", required = false) String requestedMode,
            HttpServletRequest request
    ) {
        if (!office.isEnabled()) {
            return error(HttpStatus.SERVICE_UNAVAILABLE, "Editor online belum diaktifkan di server (onlyoffice.properties).");
        }
        File file = resolveFile(rawPath, filename);
        if (file == null) {
            return error(HttpStatus.NOT_FOUND, "File tidak ditemukan.");
        }
        String ext = OnlyOfficeService.extensionOf(file.getName());
        String docType = office.documentType(ext);
        if (docType == null) {
            return error(HttpStatus.BAD_REQUEST, "Format ." + ext + " tidak bisa dibuka di editor online.");
        }
        boolean canEdit = office.isEditable(ext) && !"view".equalsIgnoreCase(requestedMode);

        String actor = resolveActor(request, userName);
        String key = office.keyFor(file);
        String folderMasked = storageConfig.maskPath(file.getParent());
        String query = "p=" + enc(folderMasked) + "&n=" + enc(file.getName()) + "&s=" + office.signPath(file);

        Map<String, Object> permissions = new LinkedHashMap<>();
        permissions.put("edit", canEdit);
        permissions.put("download", true);
        permissions.put("print", true);
        permissions.put("comment", canEdit);

        Map<String, Object> document = new LinkedHashMap<>();
        document.put("fileType", ext);
        document.put("key", key);
        document.put("title", file.getName());
        document.put("url", office.getAppUrl() + "/api/office/file?" + query);
        document.put("permissions", permissions);

        Map<String, Object> user = new LinkedHashMap<>();
        user.put("id", office.userIdFor(actor));
        user.put("name", actor);

        Map<String, Object> customization = new LinkedHashMap<>();
        customization.put("autosave", true);
        customization.put("forcesave", true); // Ctrl+S / Save writes to the shared folder immediately
        customization.put("compactHeader", true);

        Map<String, Object> editorConfig = new LinkedHashMap<>();
        editorConfig.put("mode", canEdit ? "edit" : "view");
        editorConfig.put("lang", office.getLang());
        editorConfig.put("callbackUrl", office.getAppUrl() + "/api/office/callback?" + query);
        editorConfig.put("user", user);
        editorConfig.put("customization", customization);
        editorConfig.put("coEditing", Map.of("mode", "fast", "change", true));

        Map<String, Object> cfg = new LinkedHashMap<>();
        cfg.put("document", document);
        cfg.put("documentType", docType);
        cfg.put("editorConfig", editorConfig);
        cfg.put("width", "100%");
        cfg.put("height", "100%");
        cfg.put("type", "desktop");
        cfg.put("token", office.createJwt(new LinkedHashMap<>(cfg)));

        activityLog.log(ActivityLogService.OPEN_ONLINE, actor, deviceResolver.resolveClientIp(request),
                folderMasked, file.getName(), file.length(), canEdit ? "Dibuka di editor online" : "Dilihat di editor online");

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("doc_server_url", office.getPublicUrl());
        body.put("can_edit", canEdit);
        body.put("config", cfg);
        return ResponseEntity.ok(body);
    }

    /** Document Server downloads the file it is going to open. */
    @GetMapping("/file")
    public ResponseEntity<Resource> file(@RequestParam("p") String folder, @RequestParam("n") String name,
                                         @RequestParam("s") String signature) {
        File file = resolveFile(folder, name);
        if (file == null || !office.verifyPathSignature(file, signature)) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).build();
        }
        return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_OCTET_STREAM)
                .contentLength(file.length())
                .body(new FileSystemResource(file));
    }

    /**
     * Session events from the Document Server. Status 2 (everyone closed, changes made) and
     * 6 (forced save, e.g. Ctrl+S) carry a URL to the edited file, which replaces the original.
     * Reply {"error":0} on success; any other value makes the Document Server keep the changes and warn.
     */
    @PostMapping("/callback")
    public Map<String, Object> callback(@RequestParam("p") String folder, @RequestParam("n") String name,
                                        @RequestParam("s") String signature, @RequestBody Map<String, Object> body,
                                        HttpServletRequest request) {
        File file = resolveFile(folder, name);
        if (file == null || !office.verifyPathSignature(file, signature)) {
            return Map.of("error", 1);
        }
        String header = request.getHeader("Authorization");
        if (header != null && header.startsWith("Bearer ") && !office.verifyJwt(header.substring(7))) {
            return Map.of("error", 1);
        }
        Object bodyToken = body.get("token");
        if (bodyToken instanceof String t && !office.verifyJwt(t)) {
            return Map.of("error", 1);
        }

        int status = body.get("status") instanceof Number n ? n.intValue() : 0;
        String key = Objects.toString(body.get("key"), "");
        String url = Objects.toString(body.get("url"), "");

        switch (status) {
            case 2, 6 -> {
                if (url.isBlank() || !saveFromUrl(url, file)) {
                    return Map.of("error", 1);
                }
                activityLog.log(ActivityLogService.EDIT_ONLINE, editorsOf(body), null,
                        storageConfig.maskPath(file.getParent()), file.getName(), file.length(),
                        status == 6 ? "Disimpan dari editor online" : "Disimpan otomatis setelah semua editor ditutup");
                if (status == 2) office.releaseKey(file, key);
            }
            case 3, 4 -> office.releaseKey(file, key);
            default -> { }
        }
        return Map.of("error", 0);
    }

    private boolean saveFromUrl(String url, File target) {
        Path tmp = target.toPath().resolveSibling(".~onlyoffice-" + target.getName() + ".tmp");
        try {
            HttpResponse<InputStream> resp = http.send(
                    HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofMinutes(10)).GET().build(),
                    HttpResponse.BodyHandlers.ofInputStream());
            if (resp.statusCode() != 200) {
                resp.body().close();
                System.err.println("ONLYOFFICE: gagal mengambil file tersimpan, HTTP " + resp.statusCode());
                return false;
            }
            try (InputStream in = resp.body()) {
                Files.copy(in, tmp, StandardCopyOption.REPLACE_EXISTING);
            }
            try {
                Files.move(tmp, target.toPath(), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
            } catch (AtomicMoveNotSupportedException e) {
                Files.move(tmp, target.toPath(), StandardCopyOption.REPLACE_EXISTING);
            }
            return true;
        } catch (Exception e) {
            // Typical cause: the file is open in desktop Excel, which locks it on Windows.
            System.err.println("ONLYOFFICE: gagal menyimpan " + target + ": " + e.getMessage());
            try { Files.deleteIfExists(tmp); } catch (Exception ignored) { }
            return false;
        }
    }

    private String editorsOf(Map<String, Object> body) {
        if (body.get("users") instanceof List<?> ids && !ids.isEmpty()) {
            List<String> names = new ArrayList<>();
            for (Object id : ids) names.add(office.userNameFor(String.valueOf(id)));
            return String.join(", ", names);
        }
        return "Editor online";
    }

    /** The file inside the allowed storage folder, or null. */
    private File resolveFile(String rawFolder, String filename) {
        if (filename == null || filename.isBlank()) return null;
        String physicalFolder = storageConfig.unmaskPath(rawFolder);
        if (!storageConfig.isWithinAllowedBase(physicalFolder)) return null;
        File file = new File(physicalFolder, new File(filename).getName());
        return file.isFile() ? file : null;
    }

    private String resolveActor(HttpServletRequest request, String providedName) {
        String n = providedName == null ? "" : providedName.trim();
        if (n.isEmpty() || "Anonim".equalsIgnoreCase(n) || "DESKTOP".equalsIgnoreCase(n)) {
            return deviceResolver.resolveClientDeviceName(request, null);
        }
        return n;
    }

    private static String enc(String s) {
        return URLEncoder.encode(s, StandardCharsets.UTF_8);
    }

    private static ResponseEntity<Map<String, Object>> error(HttpStatus status, String message) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("success", false);
        m.put("message", message);
        return ResponseEntity.status(status).body(m);
    }
}
