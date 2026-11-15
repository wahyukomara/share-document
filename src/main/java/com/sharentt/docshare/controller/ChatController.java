package com.sharentt.docshare.controller;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import com.sharentt.docshare.config.AppStorageConfig;
import com.sharentt.docshare.config.ClientDeviceResolver;
import com.sharentt.docshare.model.ChatMessage;
import com.sharentt.docshare.repository.ChatMessageRepository;
import jakarta.annotation.PostConstruct;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.File;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicLong;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/chat")
@CrossOrigin(origins = "*")
public class ChatController {

    private static final DateTimeFormatter FULL_FORMATTER = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");
    private static final DateTimeFormatter TIME_FORMATTER = DateTimeFormatter.ofPattern("HH:mm");
    private static final long PRESENCE_TIMEOUT_MS = 45_000L;

    @Autowired
    private ChatMessageRepository chatRepository;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private AppStorageConfig storageConfig;

    @Autowired
    private ClientDeviceResolver deviceResolver;

    private final CopyOnWriteArrayList<SseEmitter> emitters = new CopyOnWriteArrayList<>();
    private final Map<String, UserPresence> activeUsers = new ConcurrentHashMap<>();
    private final List<ChatMessage> fallbackMessages = Collections.synchronizedList(new ArrayList<>());
    private final AtomicLong fallbackIdGenerator = new AtomicLong(1);
    private final ObjectMapper objectMapper = new ObjectMapper().registerModule(new JavaTimeModule());
    private volatile boolean dbAvailable = false;

    private static class UserPresence {
        String name;
        String ip;
        String room;
        long lastSeen;

        UserPresence(String name, String ip, String room, long lastSeen) {
            this.name = name;
            this.ip = ip;
            this.room = room;
            this.lastSeen = lastSeen;
        }
    }

    @PostConstruct
    public void init() {
        loadFallbackFromFile();
        try {
            jdbcTemplate.execute("""
                CREATE TABLE IF NOT EXISTS chat_messages (
                    id BIGSERIAL PRIMARY KEY,
                    room VARCHAR(255) NOT NULL DEFAULT 'general',
                    sender_name VARCHAR(150) NOT NULL,
                    message TEXT NOT NULL,
                    attachment_name VARCHAR(500),
                    attachment_path VARCHAR(1000),
                    attachment_size VARCHAR(100),
                    reply_to_id BIGINT,
                    reply_to_sender VARCHAR(150),
                    reply_to_text VARCHAR(500),
                    ip_address VARCHAR(100),
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
            """);
            dbAvailable = true;
        } catch (Exception e) {
            System.err.println("Info: Menggunakan penyimpanan lokal untuk Chat (DB init: " + e.getMessage() + ")");
            dbAvailable = false;
        }
    }

    private File getFallbackFile() {
        File dir = new File(storageConfig.getDefaultPath());
        if (!dir.exists()) {
            dir.mkdirs();
        }
        return new File(dir, ".chat_messages_store.json");
    }

    private synchronized void loadFallbackFromFile() {
        try {
            File file = getFallbackFile();
            if (file.exists() && file.isFile()) {
                List<ChatMessage> loaded = objectMapper.readValue(file, new TypeReference<List<ChatMessage>>() {});
                fallbackMessages.clear();
                if (loaded != null) {
                    fallbackMessages.addAll(loaded);
                    long maxId = loaded.stream()
                            .mapToLong(m -> m.getId() != null ? m.getId() : 0L)
                            .max()
                            .orElse(0L);
                    fallbackIdGenerator.set(maxId + 1);
                }
            }
        } catch (Exception ignored) {}
    }

    private synchronized void saveFallbackToFile() {
        try {
            File file = getFallbackFile();
            List<ChatMessage> snapshot;
            synchronized (fallbackMessages) {
                snapshot = new ArrayList<>(fallbackMessages);
            }
            objectMapper.writerWithDefaultPrettyPrinter().writeValue(file, snapshot);
        } catch (Exception ignored) {}
    }

    /**
     * Real-time SSE stream for instant chat messages
     */
    @GetMapping(value = "/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter streamChat() {
        SseEmitter emitter = new SseEmitter(300_000L); // 5 minutes per connection
        emitters.add(emitter);

        emitter.onCompletion(() -> emitters.remove(emitter));
        emitter.onTimeout(() -> emitters.remove(emitter));
        emitter.onError((e) -> emitters.remove(emitter));

        try {
            emitter.send(SseEmitter.event()
                    .name("connected")
                    .data(Map.of("status", "ok", "online_users", getOnlineUsersList())));
        } catch (Exception e) {
            emitters.remove(emitter);
        }

        return emitter;
    }

    /**
     * Get messages for a room and update user presence
     */
    @GetMapping("/messages")
    public ResponseEntity<Map<String, Object>> getMessages(
            @RequestParam(value = "room", defaultValue = "general") String room,
            @RequestParam(value = "sender", required = false) String sender,
            @RequestParam(value = "device_model", required = false) String deviceModel,
            HttpServletRequest request
    ) {
        String cleanRoom = normalizeRoom(room);
        String clientIp = deviceResolver.resolveClientIp(request);
        String detectedName = deviceResolver.resolveClientDeviceName(request, deviceModel);

        String effectiveSender = (sender == null || sender.trim().isEmpty()
                || "Anonim".equalsIgnoreCase(sender.trim())
                || "DESKTOP".equalsIgnoreCase(sender.trim()))
                ? detectedName
                : sender.trim();

        updateUserPresence(effectiveSender, clientIp, cleanRoom);

        List<ChatMessage> messages = fetchRoomMessages(cleanRoom);
        List<Map<String, Object>> formattedMessages = messages.stream()
                .map(this::toMessageMap)
                .collect(Collectors.toList());

        List<Map<String, Object>> onlineList = getOnlineUsersList();
        Map<String, Object> response = new HashMap<>();
        response.put("success", true);
        response.put("room", cleanRoom);
        response.put("detected_name", detectedName);
        response.put("effective_sender", effectiveSender);
        response.put("client_ip", clientIp);
        response.put("messages", formattedMessages);
        response.put("online_users", onlineList);
        response.put("online_count", onlineList.size());

        return ResponseEntity.ok(response);
    }

    /**
     * Send a new chat message
     */
    @PostMapping("/messages")
    public ResponseEntity<Map<String, Object>> sendMessage(
            @RequestBody Map<String, Object> payload,
            HttpServletRequest request
    ) {
        String room = normalizeRoom(asString(payload.get("room"), "general"));
        String deviceModel = asString(payload.get("device_model"), null);
        String rawSender = asString(payload.get("sender_name"), "").trim();
        String detectedName = deviceResolver.resolveClientDeviceName(request, deviceModel);

        String senderName = (rawSender.isEmpty()
                || "Anonim".equalsIgnoreCase(rawSender)
                || "DESKTOP".equalsIgnoreCase(rawSender))
                ? detectedName
                : rawSender;

        String messageText = asString(payload.get("message"), "").trim();
        String attachmentName = asString(payload.get("attachment_name"), null);
        String attachmentPath = asString(payload.get("attachment_path"), null);
        String attachmentSize = asString(payload.get("attachment_size"), null);

        if (messageText.isEmpty() && (attachmentName == null || attachmentName.isEmpty())) {
            return ResponseEntity.badRequest().body(Map.of(
                "success", false,
                "message", "Pesan atau lampiran tidak boleh kosong."
            ));
        }

        if (messageText.isEmpty() && attachmentName != null) {
            messageText = "Membagikan dokumen: " + attachmentName;
        }

        Long replyToId = null;
        if (payload.get("reply_to_id") != null) {
            try {
                replyToId = Long.valueOf(payload.get("reply_to_id").toString());
            } catch (NumberFormatException ignored) {}
        }
        String replyToSender = asString(payload.get("reply_to_sender"), null);
        String replyToText = asString(payload.get("reply_to_text"), null);

        String clientIp = deviceResolver.resolveClientIp(request);
        updateUserPresence(senderName, clientIp, room);

        ChatMessage msg = new ChatMessage();
        msg.setRoom(room);
        msg.setSenderName(senderName);
        msg.setMessage(messageText);
        msg.setAttachmentName(attachmentName);
        msg.setAttachmentPath(attachmentPath);
        msg.setAttachmentSize(attachmentSize);
        msg.setReplyToId(replyToId);
        msg.setReplyToSender(replyToSender);
        msg.setReplyToText(replyToText);
        msg.setIpAddress(clientIp);
        msg.setCreatedAt(LocalDateTime.now());

        ChatMessage saved = saveChatMessage(msg);
        Map<String, Object> msgMap = toMessageMap(saved);

        broadcastEvent("message", Map.of(
            "message", msgMap,
            "online_users", getOnlineUsersList()
        ));

        return ResponseEntity.ok(Map.of(
            "success", true,
            "message_data", msgMap,
            "online_users", getOnlineUsersList()
        ));
    }

    /**
     * Delete a chat message
     */
    @PostMapping("/delete")
    public ResponseEntity<Map<String, Object>> deleteMessage(@RequestBody Map<String, Object> payload) {
        if (payload.get("id") == null) {
            return ResponseEntity.badRequest().body(Map.of("success", false, "message", "ID pesan diperlukan."));
        }

        Long id;
        try {
            id = Long.valueOf(payload.get("id").toString());
        } catch (NumberFormatException e) {
            return ResponseEntity.badRequest().body(Map.of("success", false, "message", "ID pesan tidak valid."));
        }

        boolean removed = deleteChatMessageById(id);
        if (removed) {
            broadcastEvent("delete", Map.of("id", id));
            return ResponseEntity.ok(Map.of("success", true, "id", id, "message", "Pesan dihapus."));
        } else {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("success", false, "message", "Pesan tidak ditemukan."));
        }
    }

    /**
     * Heartbeat presence endpoint
     */
    @PostMapping("/presence")
    public ResponseEntity<Map<String, Object>> heartbeat(
            @RequestBody Map<String, String> payload,
            HttpServletRequest request
    ) {
        String rawSender = payload.getOrDefault("sender_name", "").trim();
        String deviceModel = payload.get("device_model");
        String clientIp = deviceResolver.resolveClientIp(request);
        String senderName = (rawSender.isEmpty()
                || "Anonim".equalsIgnoreCase(rawSender)
                || "DESKTOP".equalsIgnoreCase(rawSender))
                ? deviceResolver.resolveClientDeviceName(request, deviceModel)
                : rawSender;
        String room = normalizeRoom(payload.getOrDefault("room", "general"));

        updateUserPresence(senderName, clientIp, room);
        List<Map<String, Object>> onlineList = getOnlineUsersList();

        return ResponseEntity.ok(Map.of(
            "success", true,
            "online_users", onlineList,
            "online_count", onlineList.size()
        ));
    }

    private List<ChatMessage> fetchRoomMessages(String room) {
        if (dbAvailable) {
            try {
                List<ChatMessage> desc = chatRepository.findTop200ByRoomOrderByIdDesc(room);
                List<ChatMessage> asc = new ArrayList<>(desc);
                Collections.reverse(asc);
                return asc;
            } catch (Exception e) {
                dbAvailable = false;
            }
        }
        synchronized (fallbackMessages) {
            List<ChatMessage> filtered = fallbackMessages.stream()
                    .filter(m -> room.equalsIgnoreCase(m.getRoom()))
                    .collect(Collectors.toList());
            int start = Math.max(0, filtered.size() - 200);
            return new ArrayList<>(filtered.subList(start, filtered.size()));
        }
    }

    private ChatMessage saveChatMessage(ChatMessage msg) {
        if (dbAvailable) {
            try {
                ChatMessage saved = chatRepository.save(msg);
                // Keep fallback synced as well
                synchronized (fallbackMessages) {
                    fallbackMessages.add(saved);
                    if (fallbackMessages.size() > 1000) {
                        fallbackMessages.remove(0);
                    }
                }
                saveFallbackToFile();
                return saved;
            } catch (Exception e) {
                dbAvailable = false;
            }
        }

        msg.setId(fallbackIdGenerator.getAndIncrement());
        synchronized (fallbackMessages) {
            fallbackMessages.add(msg);
            if (fallbackMessages.size() > 1000) {
                fallbackMessages.remove(0);
            }
        }
        saveFallbackToFile();
        return msg;
    }

    private boolean deleteChatMessageById(Long id) {
        boolean deleted = false;
        if (dbAvailable) {
            try {
                if (chatRepository.existsById(id)) {
                    chatRepository.deleteById(id);
                    deleted = true;
                }
            } catch (Exception e) {
                dbAvailable = false;
            }
        }
        synchronized (fallbackMessages) {
            boolean removedFallback = fallbackMessages.removeIf(m -> Objects.equals(m.getId(), id));
            if (removedFallback) {
                deleted = true;
                saveFallbackToFile();
            }
        }
        return deleted;
    }

    private void updateUserPresence(String name, String ip, String room) {
        long now = System.currentTimeMillis();
        String key = name.toLowerCase(Locale.ROOT) + "|" + (ip != null ? ip : "");
        activeUsers.put(key, new UserPresence(name, ip, room, now));
        cleanupStaleUsers(now);
    }

    private void cleanupStaleUsers(long now) {
        activeUsers.entrySet().removeIf(entry -> (now - entry.getValue().lastSeen) > PRESENCE_TIMEOUT_MS);
    }

    private List<Map<String, Object>> getOnlineUsersList() {
        long now = System.currentTimeMillis();
        cleanupStaleUsers(now);

        Map<String, Map<String, Object>> uniqueByDevice = new LinkedHashMap<>();
        activeUsers.values().stream()
                .sorted((a, b) -> Long.compare(b.lastSeen, a.lastSeen))
                .forEach(u -> {
                    String ip = u.ip != null ? u.ip : "-";
                    String normKey = u.name.toLowerCase(Locale.ROOT) + "|" + ip;
                    uniqueByDevice.putIfAbsent(normKey, Map.of(
                        "name", u.name,
                        "ip", ip,
                        "room", u.room != null ? u.room : "general",
                        "last_seen", u.lastSeen
                    ));
                });

        return new ArrayList<>(uniqueByDevice.values());
    }

    private void broadcastEvent(String eventName, Object data) {
        List<SseEmitter> deadEmitters = new ArrayList<>();
        for (SseEmitter emitter : emitters) {
            try {
                emitter.send(SseEmitter.event().name(eventName).data(data));
            } catch (Exception e) {
                deadEmitters.add(emitter);
            }
        }
        if (!deadEmitters.isEmpty()) {
            emitters.removeAll(deadEmitters);
        }
    }

    private Map<String, Object> toMessageMap(ChatMessage m) {
        LocalDateTime dt = m.getCreatedAt() != null ? m.getCreatedAt() : LocalDateTime.now();
        Map<String, Object> map = new HashMap<>();
        map.put("id", m.getId());
        map.put("room", m.getRoom() != null ? m.getRoom() : "general");
        map.put("sender_name", m.getSenderName() != null ? m.getSenderName() : "Anonim");
        map.put("message", m.getMessage() != null ? m.getMessage() : "");
        map.put("attachment_name", m.getAttachmentName());
        map.put("attachment_path", m.getAttachmentPath());
        map.put("attachment_size", m.getAttachmentSize());
        map.put("reply_to_id", m.getReplyToId());
        map.put("reply_to_sender", m.getReplyToSender());
        map.put("reply_to_text", m.getReplyToText());
        map.put("ip_address", m.getIpAddress() != null ? m.getIpAddress() : "-");
        map.put("created_at", dt.format(FULL_FORMATTER));
        map.put("time_short", dt.format(TIME_FORMATTER));
        return map;
    }

    private static String normalizeRoom(String rawRoom) {
        if (rawRoom == null || rawRoom.trim().isEmpty()) return "general";
        return rawRoom.trim();
    }

    private static String asString(Object val, String defaultVal) {
        if (val == null) return defaultVal;
        String s = val.toString();
        return s.isEmpty() ? defaultVal : s;
    }
}
