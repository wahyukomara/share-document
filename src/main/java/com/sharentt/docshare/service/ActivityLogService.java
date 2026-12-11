package com.sharentt.docshare.service;

import com.sharentt.docshare.config.AppStorageConfig;
import jakarta.annotation.PostConstruct;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.io.File;
import java.io.FileWriter;
import java.io.PrintWriter;
import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;

/**
 * Records who did what to which file (upload, download, delete, ...).
 * Stored in PostgreSQL table "activity_logs"; if the database is unavailable,
 * entries are appended to a plain text file in the default storage folder so nothing is lost.
 */
@Service
public class ActivityLogService {

    public static final String UPLOAD = "UPLOAD";
    public static final String DOWNLOAD = "DOWNLOAD";
    public static final String DOWNLOAD_ZIP = "DOWNLOAD_ZIP";
    public static final String DELETE = "DELETE";
    public static final String CREATE_FOLDER = "CREATE_FOLDER";
    public static final String OPEN_FOLDER = "OPEN_FOLDER";
    public static final String OPEN_ONLINE = "OPEN_ONLINE";
    public static final String EDIT_ONLINE = "EDIT_ONLINE";

    private static final DateTimeFormatter FMT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private AppStorageConfig storageConfig;

    private volatile boolean dbAvailable = false;

    @PostConstruct
    public void init() {
        try {
            jdbcTemplate.execute("""
                CREATE TABLE IF NOT EXISTS activity_logs (
                    id BIGSERIAL PRIMARY KEY,
                    action VARCHAR(50) NOT NULL,
                    actor_name VARCHAR(200),
                    ip_address VARCHAR(100),
                    folder_path VARCHAR(1000),
                    file_name VARCHAR(1000),
                    file_size BIGINT,
                    details TEXT,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
            """);
            jdbcTemplate.execute("CREATE INDEX IF NOT EXISTS idx_activity_logs_created_at ON activity_logs (created_at DESC)");
            dbAvailable = true;
        } catch (Exception e) {
            System.err.println("Info: activity_logs tidak bisa dibuat di DB, log disimpan ke file (" + e.getMessage() + ")");
            dbAvailable = false;
        }
    }

    /** Record one activity. Never throws: logging must not break the actual file operation. */
    public void log(String action, String actor, String ip, String folderPath, String fileName, Long fileSize, String details) {
        LocalDateTime now = LocalDateTime.now();
        String safeActor = (actor == null || actor.isBlank()) ? "Anonim" : truncate(actor.trim(), 200);
        if (dbAvailable) {
            try {
                jdbcTemplate.update(
                    "INSERT INTO activity_logs (action, actor_name, ip_address, folder_path, file_name, file_size, details, created_at) VALUES (?,?,?,?,?,?,?,?)",
                    action, safeActor, truncate(ip, 100), truncate(folderPath, 1000), truncate(fileName, 1000), fileSize, details, Timestamp.valueOf(now)
                );
                return;
            } catch (Exception e) {
                System.err.println("Gagal menyimpan activity log ke DB: " + e.getMessage());
            }
        }
        appendToFile(now, action, safeActor, ip, folderPath, fileName, fileSize, details);
    }

    /** Newest first. All filters are optional. */
    public List<Map<String, Object>> list(int limit, String action, String query) {
        if (!dbAvailable) return List.of();
        int safeLimit = Math.max(1, Math.min(limit, 2000));
        StringBuilder sql = new StringBuilder(
            "SELECT id, action, actor_name, ip_address, folder_path, file_name, file_size, details, created_at FROM activity_logs WHERE 1=1");
        List<Object> args = new ArrayList<>();
        if (action != null && !action.isBlank() && !"ALL".equalsIgnoreCase(action)) {
            sql.append(" AND action = ?");
            args.add(action.toUpperCase());
        }
        if (query != null && !query.isBlank()) {
            sql.append(" AND (actor_name ILIKE ? OR file_name ILIKE ? OR folder_path ILIKE ? OR ip_address ILIKE ?)");
            String like = "%" + query.trim() + "%";
            args.add(like); args.add(like); args.add(like); args.add(like);
        }
        sql.append(" ORDER BY created_at DESC, id DESC LIMIT ").append(safeLimit);

        return jdbcTemplate.query(sql.toString(), (rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", rs.getLong("id"));
            m.put("action", rs.getString("action"));
            m.put("actor_name", rs.getString("actor_name"));
            m.put("ip_address", rs.getString("ip_address"));
            m.put("folder_path", rs.getString("folder_path"));
            m.put("file_name", rs.getString("file_name"));
            long size = rs.getLong("file_size");
            m.put("file_size", rs.wasNull() ? null : size);
            m.put("details", rs.getString("details"));
            Timestamp ts = rs.getTimestamp("created_at");
            m.put("created_at", ts != null ? ts.toLocalDateTime().format(FMT) : "");
            return m;
        }, args.toArray());
    }

    public boolean isDbAvailable() {
        return dbAvailable;
    }

    private synchronized void appendToFile(LocalDateTime now, String action, String actor, String ip,
                                           String folderPath, String fileName, Long fileSize, String details) {
        try {
            File dir = new File(storageConfig.getDefaultPath());
            if (!dir.exists()) dir.mkdirs();
            File f = new File(dir, ".activity_log.txt");
            try (PrintWriter pw = new PrintWriter(new FileWriter(f, StandardCharsets.UTF_8, true))) {
                pw.println(String.join(" | ",
                    now.format(FMT), action, actor, nz(ip), nz(folderPath), nz(fileName),
                    fileSize == null ? "-" : fileSize.toString(), nz(details)));
            }
        } catch (Exception ignored) {
        }
    }

    private static String nz(String s) {
        return s == null ? "-" : s;
    }

    private static String truncate(String s, int max) {
        if (s == null) return null;
        return s.length() <= max ? s : s.substring(0, max);
    }
}
