package com.sharentt.docshare.controller;

import com.sharentt.docshare.config.AppStorageConfig;
import com.sharentt.docshare.config.ClientDeviceResolver;
import com.sharentt.docshare.model.FileUploadMeta;
import com.sharentt.docshare.repository.FileUploadMetaRepository;
import com.sharentt.docshare.service.ActivityLogService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.nio.file.StandardCopyOption;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.*;

@RestController
@RequestMapping("/api")
@CrossOrigin(origins = "*")
public class DocumentShareController {

    private static final DateTimeFormatter DATE_TIME_FORMATTER = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");

    @Autowired
    private FileUploadMetaRepository metaRepository;

    @Autowired
    private AppStorageConfig storageConfig;

    @Autowired
    private ClientDeviceResolver deviceResolver;

    @Autowired
    private ActivityLogService activityLog;

    /** Name to record in the activity log: the name the user set in the UI, else the detected device name. */
    private String resolveActor(HttpServletRequest request, String providedName) {
        String n = providedName == null ? "" : providedName.trim();
        if (n.isEmpty() || "Anonim".equalsIgnoreCase(n) || "DESKTOP".equalsIgnoreCase(n)) {
            return deviceResolver.resolveClientDeviceName(request, null);
        }
        return n;
    }

    /**
     * Activity log: who uploaded / downloaded / deleted what, newest first.
     */
    @GetMapping("/activity")
    public ResponseEntity<Map<String, Object>> listActivity(
            @RequestParam(value = "limit", defaultValue = "300") int limit,
            @RequestParam(value = "action", required = false) String action,
            @RequestParam(value = "q", required = false) String query
    ) {
        Map<String, Object> resp = new HashMap<>();
        try {
            resp.put("success", true);
            resp.put("db_available", activityLog.isDbAvailable());
            resp.put("logs", activityLog.list(limit, action, query));
            return ResponseEntity.ok(resp);
        } catch (Exception e) {
            resp.put("success", false);
            resp.put("message", "Gagal memuat log aktivitas: " + e.getMessage());
            resp.put("logs", List.of());
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body(resp);
        }
    }

    /**
     * Get presets and system configurations
     */
    @GetMapping("/presets")
    public ResponseEntity<Map<String, Object>> getPresets(
            @RequestParam(value = "device_model", required = false) String deviceModel,
            HttpServletRequest request,
            HttpServletResponse httpResponse
    ) {
        httpResponse.setHeader("Accept-CH", "Sec-CH-UA-Model, Sec-CH-UA-Platform, Sec-CH-UA-Platform-Version");
        storageConfig.reloadIfModified();
        String defaultDisplay = storageConfig.getVirtualPrefix();
        String defaultPhysical = storageConfig.getDefaultPath();

        List<Map<String, String>> presets = new ArrayList<>();
        presets.add(Map.of("label", "Shared (Default)", "display_path", defaultDisplay, "group", "Penyimpanan Aplikasi"));

        // Scan subdirectories in default storage folder for dynamic presets
        try {
            File defDir = new File(defaultPhysical);
            if (defDir.exists() && defDir.isDirectory()) {
                File[] subs = defDir.listFiles(File::isDirectory);
                if (subs != null) {
                    for (File s : subs) {
                        String masked = storageConfig.maskPath(s.getAbsolutePath());
                        presets.add(Map.of("label", "Shared / " + s.getName(), "display_path", masked, "group", "Penyimpanan Aplikasi"));
                    }
                }
            }
        } catch (Exception ignored) {}

        // Add workspace presets
        presets.add(Map.of("label", "Workspace (Data Apr to Jul 2026)", "display_path", "C:\\Workspace\\Data Apr to Jul 2026", "group", "Workspace & Lokasi Eksternal"));
        presets.add(Map.of("label", "Workspace Root", "display_path", "C:\\Workspace", "group", "Workspace & Lokasi Eksternal"));

        String defaultUploader = deviceResolver.resolveClientDeviceName(request, deviceModel);
        String clientIp = deviceResolver.resolveClientIp(request);

        Map<String, Object> response = new HashMap<>();
        response.put("presets", presets);
        response.put("default_display_path", defaultDisplay);
        response.put("default_uploader", defaultUploader);
        response.put("client_ip", clientIp);

        return ResponseEntity.ok(response);
    }

    /**
     * List files in directory
     */
    @GetMapping("/files")
    public ResponseEntity<Map<String, Object>> listFiles(@RequestParam("target_path") String rawPath) {
        String targetPhysicalPath = storageConfig.unmaskPath(rawPath);
        String displayPath = storageConfig.maskPath(targetPhysicalPath);
        boolean canCreateHere = storageConfig.isAllowedForCreation(rawPath, targetPhysicalPath);

        File dir = new File(targetPhysicalPath);

        if (!dir.exists()) {
            Map<String, Object> notFound = new HashMap<>();
            notFound.put("success", true);
            notFound.put("exists", false);
            notFound.put("is_dir", false);
            notFound.put("allowed_to_create", canCreateHere);
            notFound.put("display_path", displayPath);
            notFound.put("message", canCreateHere
                    ? "Folder belum ada di /Shared. Dapat dibuat otomatis saat upload atau klik 'Buat Folder'."
                    : "Dilarang: Pembuatan folder baru hanya diizinkan di dalam /Shared (contoh: /Shared/NamaFolder).");
            notFound.put("files", Collections.emptyList());
            notFound.put("total_files", 0);
            notFound.put("total_folders", 0);
            notFound.put("total_size", 0L);
            notFound.put("total_size_formatted", "0 B");
            return ResponseEntity.ok(notFound);
        }

        if (!dir.isDirectory()) {
            return ResponseEntity.badRequest().body(Map.of(
                "success", false,
                "exists", true,
                "is_dir", false,
                "allowed_to_create", false,
                "display_path", displayPath,
                "message", "Path yang dipilih adalah file, bukan folder direktori."
            ));
        }

        try {
            // Load uploader metadata from PostgreSQL
            Map<String, String> metaMap = new HashMap<>();
            try {
                List<FileUploadMeta> records = metaRepository.findByRelativePathOrderByCreatedAtDesc(displayPath);
                for (FileUploadMeta r : records) {
                    metaMap.putIfAbsent(r.getFileName(), r.getUploaderName());
                }
            } catch (Exception ignored) {}

            File[] items = dir.listFiles();
            List<Map<String, Object>> fileList = new ArrayList<>();
            long totalSize = 0;
            int totalFiles = 0;
            int totalFolders = 0;

            if (items != null) {
                for (File f : items) {
                    String fname = f.getName();
                    if ((fname.startsWith(".") && fname.endsWith(".part")) || ".chat_messages_store.json".equals(fname)) {
                        continue;
                    }
                    boolean isDirectory = f.isDirectory();
                    long size = isDirectory ? 0 : f.length();
                    long mtime = f.lastModified();

                    if (!isDirectory) {
                        totalSize += size;
                        totalFiles++;
                    } else {
                        totalFolders++;
                    }

                    String ext = "";
                    int dotIndex = f.getName().lastIndexOf('.');
                    if (dotIndex > 0 && dotIndex < f.getName().length() - 1) {
                        ext = f.getName().substring(dotIndex + 1).toLowerCase();
                    }

                    String uploaderName = metaMap.getOrDefault(f.getName(), "-");
                    String modifiedFormatted = LocalDateTime.ofInstant(Instant.ofEpochMilli(mtime), ZoneId.systemDefault())
                            .format(DATE_TIME_FORMATTER);

                    Map<String, Object> itemMap = new HashMap<>();
                    itemMap.put("name", f.getName());
                    itemMap.put("is_dir", isDirectory);
                    itemMap.put("size", size);
                    itemMap.put("size_formatted", isDirectory ? "-" : formatBytes(size));
                    itemMap.put("extension", ext);
                    itemMap.put("uploader_name", uploaderName);
                    itemMap.put("modified_timestamp", mtime);
                    itemMap.put("modified_formatted", modifiedFormatted);

                    fileList.add(itemMap);
                }

                // Sort: folders first, then newest files first
                fileList.sort((a, b) -> {
                    boolean aDir = (boolean) a.get("is_dir");
                    boolean bDir = (boolean) b.get("is_dir");
                    if (aDir != bDir) {
                        return aDir ? -1 : 1;
                    }
                    long aTime = (long) a.get("modified_timestamp");
                    long bTime = (long) b.get("modified_timestamp");
                    return Long.compare(bTime, aTime);
                });
            }

            Map<String, Object> response = new HashMap<>();
            response.put("success", true);
            response.put("exists", true);
            response.put("is_dir", true);
            response.put("is_writable", dir.canWrite());
            response.put("allowed_to_create", canCreateHere);
            response.put("display_path", displayPath);
            response.put("files", fileList);
            response.put("total_files", totalFiles);
            response.put("total_folders", totalFolders);
            response.put("total_size", totalSize);
            response.put("total_size_formatted", formatBytes(totalSize));

            return ResponseEntity.ok(response);
        } catch (Exception e) {
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body(Map.of(
                "success", false,
                "message", "Gagal memindai direktori: " + e.getMessage()
            ));
        }
    }

    /**
     * Create directory in allowed storage
     */
    @PostMapping("/create-folder")
    public ResponseEntity<Map<String, Object>> createFolder(@RequestBody Map<String, String> payload, HttpServletRequest request) {
        String rawPath = payload.get("target_path");
        String targetPhysicalPath = storageConfig.unmaskPath(rawPath);
        String displayPath = storageConfig.maskPath(targetPhysicalPath);

        if (!storageConfig.isAllowedForCreation(rawPath, targetPhysicalPath)) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of(
                "success", false,
                "message", "Dilarang: Pembuatan folder baru hanya diperbolehkan di dalam folder /Shared (tidak diizinkan di C:/, C:/Software, dll)."
            ));
        }

        File folder = new File(targetPhysicalPath);
        if (folder.exists()) {
            return ResponseEntity.ok(Map.of(
                "success", true,
                "message", "Folder sudah ada.",
                "display_path", displayPath
            ));
        }

        if (folder.mkdirs() || folder.isDirectory()) {
            activityLog.log(ActivityLogService.CREATE_FOLDER, resolveActor(request, payload.get("user_name")),
                    deviceResolver.resolveClientIp(request), displayPath, null, null, "Folder baru dibuat");
            return ResponseEntity.ok(Map.of(
                "success", true,
                "message", "Folder '" + displayPath + "' berhasil dibuat!",
                "display_path", displayPath
            ));
        } else {
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body(Map.of(
                "success", false,
                "message", "Gagal membuat direktori: " + displayPath
            ));
        }
    }

    /**
     * Upload files
     */
    @PostMapping(value = "/upload", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<Map<String, Object>> uploadFiles(
            @RequestParam("target_path") String rawPath,
            @RequestParam(value = "uploader_name", defaultValue = "Anonim") String uploaderName,
            @RequestParam(value = "overwrite", defaultValue = "false") boolean overwrite,
            @RequestParam(value = "files[]", required = false) MultipartFile[] filesArr,
            @RequestParam(value = "file", required = false) MultipartFile singleFile,
            HttpServletRequest request
    ) {
        List<MultipartFile> fileList = new ArrayList<>();
        if (filesArr != null && filesArr.length > 0) {
            fileList.addAll(Arrays.asList(filesArr));
        }
        if (singleFile != null && !singleFile.isEmpty()) {
            fileList.add(singleFile);
        }

        if (fileList.isEmpty()) {
            return ResponseEntity.status(HttpStatus.UNPROCESSABLE_ENTITY).body(Map.of(
                "success", false,
                "message", "Tidak ada file yang dipilih untuk diupload."
            ));
        }

        String targetPhysicalPath = storageConfig.unmaskPath(rawPath);
        String displayPath = storageConfig.maskPath(targetPhysicalPath);

        File targetDir = new File(targetPhysicalPath);
        if (!targetDir.exists()) {
            if (!storageConfig.isAllowedForCreation(rawPath, targetPhysicalPath)) {
                return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of(
                    "success", false,
                    "message", "Dilarang: Folder tujuan belum ada di disk, dan pembuatan folder baru hanya diizinkan di dalam /Shared."
                ));
            }
            if (!targetDir.mkdirs() && !targetDir.isDirectory()) {
                return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body(Map.of(
                    "success", false,
                    "message", "Gagal membuat direktori tujuan: " + displayPath
                ));
            }
        }

        if (!targetDir.canWrite()) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of(
                "success", false,
                "message", "Folder tujuan tidak memiliki izin tulis (writable)."
            ));
        }

        String clientIp = deviceResolver.resolveClientIp(request);
        String finalUploader = (uploaderName == null || uploaderName.trim().isEmpty()
                || "Anonim".equalsIgnoreCase(uploaderName.trim())
                || "DESKTOP".equalsIgnoreCase(uploaderName.trim()))
                ? deviceResolver.resolveClientDeviceName(request, null)
                : uploaderName.trim();
        List<Map<String, Object>> uploaded = new ArrayList<>();
        List<Map<String, String>> errors = new ArrayList<>();

        for (MultipartFile file : fileList) {
            if (file.isEmpty()) continue;

            String originalName = Paths.get(file.getOriginalFilename()).getFileName().toString();
            String destinationFilename = originalName;
            File destFile = new File(targetDir, destinationFilename);

            if (!overwrite && destFile.exists()) {
                String baseName = originalName;
                String ext = "";
                int dotIndex = originalName.lastIndexOf('.');
                if (dotIndex > 0) {
                    baseName = originalName.substring(0, dotIndex);
                    ext = originalName.substring(dotIndex);
                }
                int counter = 1;
                while (new File(targetDir, baseName + " (" + counter + ")" + ext).exists()) {
                    counter++;
                }
                destinationFilename = baseName + " (" + counter + ")" + ext;
                destFile = new File(targetDir, destinationFilename);
            }

            try {
                file.transferTo(destFile);
                long fileSize = destFile.length();

                // Save metadata to PostgreSQL
                try {
                    FileUploadMeta meta = new FileUploadMeta(
                        destinationFilename,
                        displayPath,
                        destFile.getAbsolutePath(),
                        finalUploader,
                        fileSize,
                        clientIp,
                        LocalDateTime.now()
                    );
                    metaRepository.save(meta);
                } catch (Exception ex) {
                    // Non-fatal if metadata insert fails
                }

                activityLog.log(ActivityLogService.UPLOAD, finalUploader, clientIp, displayPath,
                        destinationFilename, fileSize,
                        !destinationFilename.equals(originalName) ? "Nama asli: " + originalName : null);

                uploaded.add(Map.of(
                    "filename", destinationFilename,
                    "original_name", originalName,
                    "size", fileSize,
                    "size_formatted", formatBytes(fileSize),
                    "uploader_name", finalUploader,
                    "path", destFile.getAbsolutePath(),
                    "overwritten", overwrite && destinationFilename.equals(originalName)
                ));
            } catch (IOException e) {
                errors.add(Map.of(
                    "original_name", originalName,
                    "error", e.getMessage()
                ));
            }
        }

        boolean success = !uploaded.isEmpty();
        String message = uploaded.size() + " file berhasil diupload oleh " + finalUploader + "." 
                + (!errors.isEmpty() ? " (" + errors.size() + " gagal)" : "");

        Map<String, Object> resp = new HashMap<>();
        resp.put("success", success);
        resp.put("message", message);
        resp.put("uploaded", uploaded);
        resp.put("errors", errors);
        resp.put("display_path", displayPath);

        return ResponseEntity.ok(resp);
    }

    /**
     * Chunked Upload for large files (4GB+ videos, archives, etc.)
     */
    @PostMapping(value = "/upload-chunk", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<Map<String, Object>> uploadFileChunk(
            @RequestParam("target_path") String rawPath,
            @RequestParam(value = "uploader_name", defaultValue = "Anonim") String uploaderName,
            @RequestParam(value = "overwrite", defaultValue = "false") boolean overwrite,
            @RequestParam("filename") String rawFilename,
            @RequestParam(value = "resolved_filename", required = false) String resolvedFilename,
            @RequestParam("upload_id") String uploadId,
            @RequestParam("chunk_index") int chunkIndex,
            @RequestParam("total_chunks") int totalChunks,
            @RequestParam("offset") long offset,
            @RequestParam("total_size") long totalSize,
            @RequestParam("chunk") MultipartFile chunk,
            HttpServletRequest request
    ) {
        String targetPhysicalPath = storageConfig.unmaskPath(rawPath);
        String displayPath = storageConfig.maskPath(targetPhysicalPath);

        File targetDir = new File(targetPhysicalPath);
        if (!targetDir.exists()) {
            if (!storageConfig.isAllowedForCreation(rawPath, targetPhysicalPath)) {
                return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of(
                    "success", false,
                    "message", "Dilarang: Folder tujuan belum ada di disk, dan pembuatan folder baru hanya diizinkan di dalam /Shared."
                ));
            }
            if (!targetDir.mkdirs() && !targetDir.isDirectory()) {
                return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body(Map.of(
                    "success", false,
                    "message", "Gagal membuat direktori tujuan: " + displayPath
                ));
            }
        }

        if (!targetDir.canWrite()) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of(
                "success", false,
                "message", "Folder tujuan tidak memiliki izin tulis (writable)."
            ));
        }

        String originalName = Paths.get(rawFilename).getFileName().toString();
        String destinationFilename = (resolvedFilename != null && !resolvedFilename.trim().isEmpty())
                ? Paths.get(resolvedFilename).getFileName().toString()
                : originalName;

        if (chunkIndex == 0 && (resolvedFilename == null || resolvedFilename.trim().isEmpty())) {
            File destCheck = new File(targetDir, destinationFilename);
            if (!overwrite && destCheck.exists()) {
                String baseName = originalName;
                String ext = "";
                int dotIndex = originalName.lastIndexOf('.');
                if (dotIndex > 0) {
                    baseName = originalName.substring(0, dotIndex);
                    ext = originalName.substring(dotIndex);
                }
                int counter = 1;
                while (new File(targetDir, baseName + " (" + counter + ")" + ext).exists()) {
                    counter++;
                }
                destinationFilename = baseName + " (" + counter + ")" + ext;
            }
        }

        String safeUploadId = uploadId.replaceAll("[^a-zA-Z0-9_-]", "");
        File partFile = new File(targetDir, "." + destinationFilename + "." + safeUploadId + ".part");
        File destFile = new File(targetDir, destinationFilename);

        try {
            try (RandomAccessFile raf = new RandomAccessFile(partFile, "rw");
                 InputStream in = chunk.getInputStream()) {
                raf.seek(offset);
                byte[] buffer = new byte[1024 * 1024]; // 1MB buffer
                int bytesRead;
                while ((bytesRead = in.read(buffer)) != -1) {
                    raf.write(buffer, 0, bytesRead);
                }
            }

            boolean isLastChunk = (chunkIndex >= totalChunks - 1);
            if (isLastChunk) {
                Files.move(partFile.toPath(), destFile.toPath(), StandardCopyOption.REPLACE_EXISTING);
                long finalSize = destFile.length();
                String finalUploader = (uploaderName == null || uploaderName.trim().isEmpty()
                        || "Anonim".equalsIgnoreCase(uploaderName.trim())
                        || "DESKTOP".equalsIgnoreCase(uploaderName.trim()))
                        ? deviceResolver.resolveClientDeviceName(request, null)
                        : uploaderName.trim();
                String clientIp = deviceResolver.resolveClientIp(request);

                try {
                    FileUploadMeta meta = new FileUploadMeta(
                        destinationFilename,
                        displayPath,
                        destFile.getAbsolutePath(),
                        finalUploader,
                        finalSize,
                        clientIp,
                        LocalDateTime.now()
                    );
                    metaRepository.save(meta);
                } catch (Exception ignored) {}

                activityLog.log(ActivityLogService.UPLOAD, finalUploader, clientIp, displayPath,
                        destinationFilename, finalSize,
                        !destinationFilename.equals(originalName) ? "Nama asli: " + originalName + " (upload bertahap)" : "Upload bertahap (chunked)");

                Map<String, Object> uploadedInfo = Map.of(
                    "filename", destinationFilename,
                    "original_name", originalName,
                    "size", finalSize,
                    "size_formatted", formatBytes(finalSize),
                    "uploader_name", finalUploader,
                    "path", destFile.getAbsolutePath(),
                    "overwritten", overwrite && destinationFilename.equals(originalName)
                );

                return ResponseEntity.ok(Map.of(
                    "success", true,
                    "completed", true,
                    "resolved_filename", destinationFilename,
                    "uploaded_file", uploadedInfo,
                    "display_path", displayPath
                ));
            } else {
                return ResponseEntity.ok(Map.of(
                    "success", true,
                    "completed", false,
                    "resolved_filename", destinationFilename,
                    "chunk_index", chunkIndex
                ));
            }
        } catch (IOException e) {
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body(Map.of(
                "success", false,
                "message", "Gagal menulis potongan file ke disk: " + e.getMessage()
            ));
        }
    }

    /**
     * Download file
     */
    @GetMapping("/download")
    public ResponseEntity<Resource> downloadFile(
            @RequestParam("target_path") String rawPath,
            @RequestParam("filename") String filename,
            @RequestParam(value = "user", required = false) String userName,
            @RequestParam(value = "source", required = false) String source,
            HttpServletRequest request
    ) {
        String targetPhysicalPath = storageConfig.unmaskPath(rawPath);
        File file = new File(targetPhysicalPath, new File(filename).getName());

        if (!file.exists() || file.isDirectory()) {
            return ResponseEntity.notFound().build();
        }

        activityLog.log(ActivityLogService.DOWNLOAD, resolveActor(request, userName),
                deviceResolver.resolveClientIp(request), storageConfig.maskPath(targetPhysicalPath),
                file.getName(), file.length(), "chat".equalsIgnoreCase(source) ? "Diunduh dari lampiran chat" : null);

        Resource resource = new FileSystemResource(file);
        String encodedFilename = URLEncoder.encode(file.getName(), StandardCharsets.UTF_8).replaceAll("\\+", "%20");

        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + file.getName() + "\"; filename*=UTF-8''" + encodedFilename)
                .contentType(MediaType.APPLICATION_OCTET_STREAM)
                .contentLength(file.length())
                .body(resource);
    }

    /**
     * Bulk download: stream the selected files of one folder as a single ZIP archive.
     * Called via a regular form POST so the browser handles the download natively.
     */
    @PostMapping("/download-zip")
    public void downloadZip(
            @RequestParam("target_path") String rawPath,
            @RequestParam("filenames") List<String> filenames,
            @RequestParam(value = "user", required = false) String userName,
            HttpServletRequest request,
            HttpServletResponse response
    ) throws IOException {
        String targetPhysicalPath = storageConfig.unmaskPath(rawPath);
        File dir = new File(targetPhysicalPath);

        List<File> files = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (String name : filenames) {
            if (name == null || name.isBlank()) continue;
            File f = new File(dir, new File(name).getName());
            if (f.exists() && f.isFile() && seen.add(f.getName())) {
                files.add(f);
            }
        }

        if (files.isEmpty()) {
            response.sendError(HttpServletResponse.SC_NOT_FOUND, "Tidak ada file yang valid untuk diunduh");
            return;
        }

        String folderName = dir.getName().isBlank() ? "files" : dir.getName();
        String zipName = folderName + "_" + LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyyMMdd_HHmmss")) + ".zip";
        String encoded = URLEncoder.encode(zipName, StandardCharsets.UTF_8).replaceAll("\\+", "%20");
        String asciiName = zipName.replaceAll("[^\\x20-\\x7E]", "_").replace("\"", "_");

        long totalSize = files.stream().mapToLong(File::length).sum();
        String fileList = String.join(", ", files.stream().map(File::getName).toList());
        activityLog.log(ActivityLogService.DOWNLOAD_ZIP, resolveActor(request, userName),
                deviceResolver.resolveClientIp(request), storageConfig.maskPath(targetPhysicalPath),
                zipName, totalSize, files.size() + " file: " + fileList);

        response.setContentType("application/zip");
        response.setHeader(HttpHeaders.CONTENT_DISPOSITION,
                "attachment; filename=\"" + asciiName + "\"; filename*=UTF-8''" + encoded);

        try (java.util.zip.ZipOutputStream zos = new java.util.zip.ZipOutputStream(response.getOutputStream())) {
            zos.setLevel(java.util.zip.Deflater.BEST_SPEED);
            byte[] buffer = new byte[64 * 1024];
            for (File f : files) {
                java.util.zip.ZipEntry entry = new java.util.zip.ZipEntry(f.getName());
                entry.setTime(f.lastModified());
                zos.putNextEntry(entry);
                try (InputStream in = Files.newInputStream(f.toPath())) {
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        zos.write(buffer, 0, read);
                    }
                }
                zos.closeEntry();
            }
            zos.finish();
        }
    }

    /**
     * Bulk delete: delete several files of one folder in a single request.
     * Body: { target_path, filenames: [...], user_name }
     */
    @PostMapping("/delete-bulk")
    public ResponseEntity<Map<String, Object>> deleteBulk(@RequestBody Map<String, Object> payload, HttpServletRequest request) {
        String rawPath = payload.get("target_path") == null ? null : payload.get("target_path").toString();
        Object namesObj = payload.get("filenames");
        String userName = payload.get("user_name") == null ? null : payload.get("user_name").toString();

        if (rawPath == null || !(namesObj instanceof List<?> rawNames) || rawNames.isEmpty()) {
            return ResponseEntity.badRequest().body(Map.of(
                "success", false,
                "message", "Tidak ada file yang dipilih untuk dihapus."
            ));
        }

        String targetPhysicalPath = storageConfig.unmaskPath(rawPath);
        String displayPath = storageConfig.maskPath(targetPhysicalPath);
        String actor = resolveActor(request, userName);
        String clientIp = deviceResolver.resolveClientIp(request);

        List<String> deleted = new ArrayList<>();
        List<Map<String, String>> failed = new ArrayList<>();
        Set<String> seen = new HashSet<>();

        for (Object o : rawNames) {
            if (o == null) continue;
            String name = new File(o.toString()).getName();
            if (name.isBlank() || !seen.add(name)) continue;
            File file = new File(targetPhysicalPath, name);

            if (!file.exists()) {
                failed.add(Map.of("filename", name, "error", "File tidak ditemukan"));
                continue;
            }
            if (file.isDirectory()) {
                failed.add(Map.of("filename", name, "error", "Penghapusan direktori tidak diizinkan"));
                continue;
            }

            String fullPath = file.getAbsolutePath();
            long size = file.length();
            if (file.delete()) {
                try {
                    metaRepository.deleteByFullPath(fullPath);
                } catch (Exception ignored) {}
                activityLog.log(ActivityLogService.DELETE, actor, clientIp, displayPath, name, size, "Hapus massal");
                deleted.add(name);
            } else {
                failed.add(Map.of("filename", name, "error", "Gagal menghapus (file mungkin sedang dibuka)"));
            }
        }

        String message = deleted.size() + " file berhasil dihapus."
                + (failed.isEmpty() ? "" : " " + failed.size() + " file gagal dihapus.");

        Map<String, Object> resp = new HashMap<>();
        resp.put("success", !deleted.isEmpty());
        resp.put("message", message);
        resp.put("deleted", deleted);
        resp.put("failed", failed);
        return ResponseEntity.ok(resp);
    }

    /**
     * Delete file
     */
    @PostMapping("/delete")
    @Transactional
    public ResponseEntity<Map<String, Object>> deleteFile(@RequestBody Map<String, String> payload, HttpServletRequest request) {
        String rawPath = payload.get("target_path");
        String filename = payload.get("filename");
        String targetPhysicalPath = storageConfig.unmaskPath(rawPath);
        File file = new File(targetPhysicalPath, new File(filename).getName());

        if (!file.exists()) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of(
                "success", false,
                "message", "File tidak ditemukan."
            ));
        }

        if (file.isDirectory()) {
            return ResponseEntity.badRequest().body(Map.of(
                "success", false,
                "message", "Penghapusan direktori tidak diizinkan."
            ));
        }

        String fullPath = file.getAbsolutePath();
        long sizeBeforeDelete = file.length();
        boolean deleted = file.delete();

        if (deleted) {
            activityLog.log(ActivityLogService.DELETE, resolveActor(request, payload.get("user_name")),
                    deviceResolver.resolveClientIp(request), storageConfig.maskPath(targetPhysicalPath),
                    file.getName(), sizeBeforeDelete, null);

            try {
                metaRepository.deleteByFullPath(fullPath);
            } catch (Exception ignored) {}

            return ResponseEntity.ok(Map.of(
                "success", true,
                "message", "File '" + filename + "' berhasil dihapus."
            ));
        } else {
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body(Map.of(
                "success", false,
                "message", "Gagal menghapus file '" + filename + "' dari disk."
            ));
        }
    }

    /**
     * Open directory in Windows File Explorer
     */
    @PostMapping("/open-folder")
    public ResponseEntity<Map<String, Object>> openFolder(@RequestBody Map<String, String> payload, HttpServletRequest request) {
        String rawPath = payload.get("target_path");
        String targetPhysicalPath = storageConfig.unmaskPath(rawPath);
        File dir = new File(targetPhysicalPath);

        if (!dir.exists()) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of(
                "success", false,
                "message", "Direktori tidak ditemukan."
            ));
        }

        try {
            new ProcessBuilder("explorer.exe", dir.getAbsolutePath()).start();
            activityLog.log(ActivityLogService.OPEN_FOLDER, resolveActor(request, payload.get("user_name")),
                    deviceResolver.resolveClientIp(request), storageConfig.maskPath(targetPhysicalPath), null, null,
                    "Dibuka di Windows Explorer (server)");
            return ResponseEntity.ok(Map.of(
                "success", true,
                "message", "Membuka folder di Windows Explorer."
            ));
        } catch (IOException e) {
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body(Map.of(
                "success", false,
                "message", "Gagal membuka direktori: " + e.getMessage()
            ));
        }
    }

    private static String formatBytes(long bytes) {
        if (bytes < 1024) return bytes + " B";
        int exp = (int) (Math.log(bytes) / Math.log(1024));
        String pre = "KMGTPE".charAt(exp - 1) + "";
        return String.format(Locale.US, "%.2f %sB", bytes / Math.pow(1024, exp), pre);
    }
}
