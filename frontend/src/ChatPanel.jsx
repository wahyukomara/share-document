import React, { useState, useEffect, useRef } from 'react';

const AVATAR_COLORS = [
  'linear-gradient(135deg, #6366f1, #4f46e5)',
  'linear-gradient(135deg, #06b6d4, #0891b2)',
  'linear-gradient(135deg, #10b981, #059669)',
  'linear-gradient(135deg, #f59e0b, #d97706)',
  'linear-gradient(135deg, #ec4899, #db2777)',
  'linear-gradient(135deg, #8b5cf6, #7c3aed)',
  'linear-gradient(135deg, #f43f5e, #e11d48)',
];

const QUICK_EMOJIS = ['👍', '🙏', '✅', '🔥', '🎉', '❤️', '😂', '👀', '📄', '🚀', '👏', '💡'];

function getAvatarGradient(name = '') {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

function getInitials(name = '') {
  const clean = (name || 'Anonim').trim();
  if (!clean) return 'AN';
  const parts = clean.split(/\s+/);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return clean.substring(0, 2).toUpperCase();
}

function playNotificationChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(587.33, ctx.currentTime); // D5
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.12); // A5
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.28);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.28);
  } catch {
    // Ignore audio context restrictions
  }
}

export default function ChatPanel({
  isOpen,
  onToggleOpen,
  isExpanded,
  onToggleExpand,
  userName,
  clientIp,
  deviceModel,
  onUserNameChange,
  targetPath,
  folderFiles,
  onNavigateFolder,
  onUploadComplete,
  pendingAttachment,
  onClearPendingAttachment,
  showToast,
  onOnlineUsersUpdate,
  onUnreadChange,
}) {
  const [activeRoom, setActiveRoom] = useState('general');
  const [messages, setMessages] = useState([]);
  const [onlineUsers, setOnlineUsers] = useState([]);
  const [myIp, setMyIp] = useState(clientIp || '');
  const [inputText, setInputText] = useState('');
  const [replyTo, setReplyTo] = useState(null);
  const [attachment, setAttachment] = useState(null);
  const [sending, setSending] = useState(false);
  const [uploadingChatFile, setUploadingChatFile] = useState(false);
  const [searchChat, setSearchChat] = useState('');
  const [showEmojiBar, setShowEmojiBar] = useState(false);
  const [showFilePickerModal, setShowFilePickerModal] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(() => localStorage.getItem('chat_sound') !== 'off');
  const [editingName, setEditingName] = useState(false);
  const [tempName, setTempName] = useState(userName);
  const [unreadCount, setUnreadCount] = useState(0);

  const messagesEndRef = useRef(null);
  const chatListRef = useRef(null);
  const chatInputRef = useRef(null);
  const directFileInputRef = useRef(null);
  const knownMessageIdsRef = useRef(new Set());
  const isOpenRef = useRef(isOpen);
  const activeRoomRef = useRef(activeRoom);
  const userNameRef = useRef(userName);
  const myIpRef = useRef(clientIp || '');
  const deviceModelRef = useRef(deviceModel || '');
  const soundEnabledRef = useRef(soundEnabled);

  useEffect(() => {
    if (clientIp) {
      setMyIp(clientIp);
      myIpRef.current = clientIp;
    }
  }, [clientIp]);

  useEffect(() => {
    if (deviceModel) {
      deviceModelRef.current = deviceModel;
    }
  }, [deviceModel]);

  useEffect(() => {
    isOpenRef.current = isOpen;
    if (isOpen) {
      setUnreadCount(0);
      if (onUnreadChange) onUnreadChange(0);
      setTimeout(() => scrollToBottom(false), 80);
    }
  }, [isOpen]);

  useEffect(() => {
    activeRoomRef.current = activeRoom;
  }, [activeRoom]);

  useEffect(() => {
    userNameRef.current = userName;
    setTempName(userName);
  }, [userName]);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
    localStorage.setItem('chat_sound', soundEnabled ? 'on' : 'off');
  }, [soundEnabled]);

  // Receive pending attachment from File Explorer "Share to Chat" button
  useEffect(() => {
    if (pendingAttachment) {
      setAttachment(pendingAttachment);
      if (onClearPendingAttachment) onClearPendingAttachment();
      setTimeout(() => {
        if (chatInputRef.current) chatInputRef.current.focus();
      }, 100);
    }
  }, [pendingAttachment]);

  const scrollToBottom = (smooth = true) => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto' });
    }
  };

  const isMessageFromMe = (msg) => {
    if (!msg) return false;
    const msgSender = (msg.sender_name || '').trim().toLowerCase();
    const currentName = (userNameRef.current || '').trim().toLowerCase();
    const msgIp = msg.ip_address && msg.ip_address !== '-' ? msg.ip_address : '';
    const currentIp = myIpRef.current || '';

    if (currentIp && msgIp && currentIp !== msgIp) {
      return false;
    }
    if (currentName && msgSender === currentName) {
      return true;
    }
    if (currentIp && msgIp && currentIp === msgIp && msgSender === 'desktop') {
      return true;
    }
    return false;
  };

  const fetchMessages = async (roomToFetch = activeRoomRef.current, isInitial = false) => {
    try {
      const senderParam = encodeURIComponent(userNameRef.current || '');
      const roomParam = encodeURIComponent(roomToFetch);
      const modelParam = encodeURIComponent(deviceModelRef.current || '');
      const res = await fetch(`/api/chat/messages?room=${roomParam}&sender=${senderParam}&device_model=${modelParam}`);
      if (!res.ok) return;
      const data = await res.json();
      if (data.success) {
        if (data.client_ip) {
          setMyIp(data.client_ip);
          myIpRef.current = data.client_ip;
        }

        const currentStored = (userNameRef.current || '').trim().toUpperCase();
        if (data.detected_name && (!currentStored || currentStored === 'DESKTOP' || currentStored === 'ANONIM')) {
          if (onUserNameChange) {
            onUserNameChange(data.detected_name, false);
          }
        }

        const incoming = data.messages || [];
        let hasNewOtherMessage = false;

        incoming.forEach(m => {
          if (!knownMessageIdsRef.current.has(m.id)) {
            knownMessageIdsRef.current.add(m.id);
            if (!isInitial && !isMessageFromMe(m)) {
              hasNewOtherMessage = true;
            }
          }
        });

        setMessages(incoming);

        if (data.online_users) {
          setOnlineUsers(data.online_users);
          if (onOnlineUsersUpdate) onOnlineUsersUpdate(data.online_users);
        }

        if (isInitial || hasNewOtherMessage) {
          setTimeout(() => scrollToBottom(!isInitial), 60);
        }

        if (hasNewOtherMessage) {
          if (soundEnabledRef.current) {
            playNotificationChime();
          }
          if (!isOpenRef.current) {
            setUnreadCount(prev => {
              const next = prev + 1;
              if (onUnreadChange) onUnreadChange(next);
              return next;
            });
          }
        }
      }
    } catch {
      // Ignore transient network errors
    }
  };

  // Load messages when room changes
  useEffect(() => {
    knownMessageIdsRef.current.clear();
    fetchMessages(activeRoom, true);
  }, [activeRoom]);

  // Set up SSE real-time stream + polling fallback + presence heartbeat
  useEffect(() => {
    let eventSource = null;
    let reconnectTimeout = null;

    const connectSSE = () => {
      try {
        eventSource = new EventSource('/api/chat/stream');

        eventSource.addEventListener('connected', (e) => {
          try {
            const payload = JSON.parse(e.data);
            if (payload.online_users) {
              setOnlineUsers(payload.online_users);
              if (onOnlineUsersUpdate) onOnlineUsersUpdate(payload.online_users);
            }
          } catch {}
        });

        eventSource.addEventListener('message', (e) => {
          try {
            const payload = JSON.parse(e.data);
            const newMsg = payload.message;
            if (payload.online_users) {
              setOnlineUsers(payload.online_users);
              if (onOnlineUsersUpdate) onOnlineUsersUpdate(payload.online_users);
            }

            if (newMsg) {
              const isCurrentRoom = (newMsg.room || 'general') === activeRoomRef.current;
              const isFromMe = isMessageFromMe(newMsg);

              if (isCurrentRoom) {
                setMessages(prev => {
                  if (prev.some(m => m.id === newMsg.id)) return prev;
                  knownMessageIdsRef.current.add(newMsg.id);
                  return [...prev, newMsg];
                });
                setTimeout(() => scrollToBottom(true), 50);
              }

              if (!isFromMe) {
                if (soundEnabledRef.current) {
                  playNotificationChime();
                }
                if (!isOpenRef.current || !isCurrentRoom) {
                  setUnreadCount(prev => {
                    const next = prev + 1;
                    if (onUnreadChange) onUnreadChange(next);
                    return next;
                  });
                }
              }
            }
          } catch {}
        });

        eventSource.addEventListener('delete', (e) => {
          try {
            const payload = JSON.parse(e.data);
            if (payload.id) {
              setMessages(prev => prev.filter(m => m.id !== payload.id));
            }
          } catch {}
        });

        eventSource.onerror = () => {
          if (eventSource) {
            eventSource.close();
          }
          reconnectTimeout = setTimeout(connectSSE, 5000);
        };
      } catch {
        reconnectTimeout = setTimeout(connectSSE, 5000);
      }
    };

    connectSSE();

    // Polling fallback & presence heartbeat every 4 seconds
    const pollInterval = setInterval(() => {
      fetchMessages(activeRoomRef.current, false);
    }, 4000);

    return () => {
      if (eventSource) eventSource.close();
      if (reconnectTimeout) clearTimeout(reconnectTimeout);
      clearInterval(pollInterval);
    };
  }, []);

  const handleSendMessage = async (e) => {
    if (e) e.preventDefault();
    const trimmed = inputText.trim();
    if (!trimmed && !attachment) return;
    if (sending) return;

    setSending(true);
    try {
      const payload = {
        room: activeRoom,
        sender_name: (userName || '').trim(),
        device_model: deviceModel || '',
        message: trimmed,
        attachment_name: attachment ? attachment.name : null,
        attachment_path: attachment ? attachment.path : null,
        attachment_size: attachment ? attachment.size_formatted : null,
        reply_to_id: replyTo ? replyTo.id : null,
        reply_to_sender: replyTo ? replyTo.sender_name : null,
        reply_to_text: replyTo ? replyTo.message : null,
      };

      const res = await fetch('/api/chat/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (data.success && data.message_data) {
        const savedMsg = data.message_data;
        if (savedMsg.sender_name && (!userName || userName.toUpperCase() === 'DESKTOP')) {
          if (onUserNameChange) onUserNameChange(savedMsg.sender_name, false);
        }
        knownMessageIdsRef.current.add(savedMsg.id);
        setMessages(prev => {
          if (prev.some(m => m.id === savedMsg.id)) return prev;
          return [...prev, savedMsg];
        });
        if (data.online_users) {
          setOnlineUsers(data.online_users);
          if (onOnlineUsersUpdate) onOnlineUsersUpdate(data.online_users);
        }
        setInputText('');
        setReplyTo(null);
        setAttachment(null);
        setShowEmojiBar(false);
        setTimeout(() => scrollToBottom(true), 40);
      } else {
        showToast('Gagal Mengirim', data.message || 'Pesan tidak terkirim', 'error');
      }
    } catch (err) {
      showToast('Error Chat', 'Gagal mengirim pesan: ' + err.message, 'error');
    } finally {
      setSending(false);
    }
  };

  const handleDeleteMessage = async (msgId) => {
    try {
      const res = await fetch('/api/chat/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: msgId, sender_name: userName }),
      });
      const data = await res.json();
      if (data.success) {
        setMessages(prev => prev.filter(m => m.id !== msgId));
      }
    } catch (err) {
      showToast('Gagal', 'Tidak dapat menghapus pesan', 'error');
    }
  };

  const handleDirectFileUpload = async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    e.target.value = '';

    setUploadingChatFile(true);
    try {
      const formData = new FormData();
      formData.append('target_path', targetPath || '/Shared');
      formData.append('uploader_name', (userName || 'Anonim').trim() || 'Anonim');
      formData.append('overwrite', 'false');
      formData.append('file', file);

      const res = await fetch('/api/upload', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (data.success && data.uploaded && data.uploaded.length > 0) {
        const up = data.uploaded[0];
        setAttachment({
          name: up.filename,
          path: data.display_path || targetPath || '/Shared',
          size_formatted: up.size_formatted,
        });
        setShowFilePickerModal(false);
        showToast('File Siap Dibagikan', `File '${up.filename}' berhasil diunggah dan dilampirkan ke chat.`, 'success');
        if (onUploadComplete) onUploadComplete();
        if (chatInputRef.current) chatInputRef.current.focus();
      } else {
        showToast('Gagal Upload', data.message || 'Gagal mengunggah lampiran chat', 'error');
      }
    } catch (err) {
      showToast('Error', 'Gagal mengunggah file lampiran: ' + err.message, 'error');
    } finally {
      setUploadingChatFile(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  const handleDownloadAttachment = (attPath, attName) => {
    const folder = attPath || '/Shared';
    const url = `/api/download?target_path=${encodeURIComponent(folder)}&filename=${encodeURIComponent(attName)}&user=${encodeURIComponent(userName || '')}&source=chat`;
    window.location.href = url;
  };

  const handleMentionUser = (name) => {
    setInputText(prev => {
      const prefix = prev && !prev.endsWith(' ') ? prev + ' ' : prev;
      return `${prefix}@${name} `;
    });
    if (chatInputRef.current) chatInputRef.current.focus();
  };

  const saveNameEdit = () => {
    const cleaned = tempName.trim() || 'Anonim';
    onUserNameChange(cleaned);
    setEditingName(false);
    showToast('Identitas Diperbarui', `Nama chat Anda diubah menjadi: ${cleaned}`, 'info');
  };

  const folderRoomKey = `folder:${targetPath || '/Shared'}`;
  const availableFilesInFolder = (folderFiles || []).filter(f => !f.is_dir);

  const filteredMessages = messages.filter(m => {
    if (!searchChat.trim()) return true;
    const q = searchChat.toLowerCase();
    return (
      (m.message && m.message.toLowerCase().includes(q)) ||
      (m.sender_name && m.sender_name.toLowerCase().includes(q)) ||
      (m.attachment_name && m.attachment_name.toLowerCase().includes(q))
    );
  });

  return (
    <>
      {/* Hidden input for uploading file directly inside chat */}
      <input
        type="file"
        ref={directFileInputRef}
        style={{ display: 'none' }}
        onChange={handleDirectFileUpload}
      />

      {/* Floating Launcher Button when Chat Drawer is closed */}
      {!isOpen && (
        <button
          type="button"
          className="chat-fab-button"
          onClick={onToggleOpen}
          title="Buka Ruang Obrolan (Live Chat)"
        >
          <div className="chat-fab-icon">
            <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
            </svg>
            {unreadCount > 0 && (
              <span className="chat-fab-badge">{unreadCount > 99 ? '99+' : unreadCount}</span>
            )}
          </div>
          <div className="chat-fab-label">
            <span>Live Chat</span>
            <small>{onlineUsers.length || 1} Online</small>
          </div>
        </button>
      )}

      {/* Main Chat Drawer / Split Container */}
      <div className={`chat-drawer ${isOpen ? 'open' : ''} ${isExpanded ? 'expanded' : ''}`}>
        {/* Top Header */}
        <div className="chat-header">
          <div className="chat-header-title-group">
            <div className="chat-header-icon">
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 8h2a2 2 0 012 2v6a2 2 0 01-2 2h-2v4l-4-4H9a1.994 1.994 0 01-1.414-.586m0 0L11 14h4a2 2 0 002-2V6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2v4l.586-.586z" />
              </svg>
              <span className="online-pulse-dot"></span>
            </div>
            <div>
              <h3>Ruang Diskusi & Chat</h3>
              <p className="chat-subtitle">
                {onlineUsers.length || 1} pengguna aktif di jaringan
              </p>
            </div>
          </div>

          <div className="chat-header-actions">
            <button
              type="button"
              className={`chat-icon-btn ${soundEnabled ? 'active' : ''}`}
              title={soundEnabled ? 'Suara Notifikasi Aktif (Klik untuk Matikan)' : 'Suara Notifikasi Mati (Klik untuk Aktifkan)'}
              onClick={() => setSoundEnabled(!soundEnabled)}
            >
              {soundEnabled ? (
                <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15.536 8.464a5 5 0 010 7.072m2.828-9.9a9 9 0 010 12.728M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z" />
                </svg>
              ) : (
                <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15zM17 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2" />
                </svg>
              )}
            </button>

            <button
              type="button"
              className="chat-icon-btn"
              title={isExpanded ? 'Perkecil Panel Chat' : 'Perlebar Panel Chat'}
              onClick={onToggleExpand}
            >
              {isExpanded ? (
                <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 9V4.5M9 9H4.5M9 9L3.75 3.75M9 15v4.5M9 15H4.5M9 15l-5.25 5.25M15 9h4.5M15 9V4.5M15 9l5.25-5.25M15 15h4.5M15 15v4.5m0-4.5l5.25 5.25" />
                </svg>
              ) : (
                <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 8V4m0 0h4M4 4l5 5m11-1V4m0 0h-4m4 0l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5l-5-5m5 5v-4m0 4h-4" />
                </svg>
              )}
            </button>

            <button
              type="button"
              className="chat-icon-btn chat-close-btn"
              title="Tutup Panel Chat"
              onClick={onToggleOpen}
            >
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        {/* User Identity & Online Users Bar */}
        <div className="chat-identity-bar">
          <div className="chat-self-profile">
            <div className="chat-avatar-sm" style={{ background: getAvatarGradient(userName) }}>
              {getInitials(userName)}
            </div>
            {editingName ? (
              <div className="chat-name-edit-inline">
                <input
                  type="text"
                  value={tempName}
                  onChange={(e) => setTempName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && saveNameEdit()}
                  placeholder="Nama Anda..."
                  autoFocus
                />
                <button type="button" className="btn-save-name" onClick={saveNameEdit}>Simpan</button>
              </div>
            ) : (
              <div className="chat-self-info" onClick={() => setEditingName(true)} title="Klik untuk mengubah nama tampilan Anda">
                <span className="self-label">Anda:</span>
                <strong className="self-name">{userName || 'Anonim'}</strong>
                <svg width="12" height="12" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                </svg>
              </div>
            )}
          </div>

          {/* Online Users Horizontal Scroll */}
          <div className="online-users-strip" title="Klik nama pengguna untuk me-mention (@)">
            {onlineUsers.map((u, idx) => (
              <button
                key={idx}
                type="button"
                className="online-user-chip"
                onClick={() => handleMentionUser(u.name)}
                title={`${u.name} (${u.ip}) - Klik untuk @mention`}
              >
                <span className="online-dot"></span>
                <span>{u.name}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Channel / Room Selector Tabs */}
        <div className="chat-rooms-bar">
          <button
            type="button"
            className={`chat-room-tab ${activeRoom === 'general' ? 'active' : ''}`}
            onClick={() => setActiveRoom('general')}
          >
            <span>🌐 Umum</span>
          </button>
          <button
            type="button"
            className={`chat-room-tab ${activeRoom === folderRoomKey ? 'active' : ''}`}
            onClick={() => setActiveRoom(folderRoomKey)}
            title={`Diskusi khusus folder: ${targetPath}`}
          >
            <span>📂 Folder Ini</span>
          </button>
          <button
            type="button"
            className={`chat-room-tab ${activeRoom === 'announcements' ? 'active' : ''}`}
            onClick={() => setActiveRoom('announcements')}
          >
            <span>📢 Info Tim</span>
          </button>
        </div>

        {/* Search Filter Bar */}
        <div className="chat-search-bar">
          <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
          <input
            type="text"
            placeholder={
              activeRoom === 'general'
                ? 'Cari pesan atau nama pengirim di Ruang Umum...'
                : activeRoom === 'announcements'
                ? 'Cari di kanal Info Tim...'
                : `Cari diskusi di folder ${targetPath}...`
            }
            value={searchChat}
            onChange={(e) => setSearchChat(e.target.value)}
          />
          {searchChat && (
            <button type="button" className="chat-search-clear" onClick={() => setSearchChat('')}>
              ✕
            </button>
          )}
        </div>

        {/* Messages Area */}
        <div className="chat-messages-container" ref={chatListRef}>
          {filteredMessages.length === 0 ? (
            <div className="chat-empty-state">
              <div className="chat-empty-icon">
                <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
                </svg>
              </div>
              <h4>{searchChat ? 'Tidak ada pesan yang cocok' : 'Belum ada percakapan di ruang ini'}</h4>
              <p>
                {searchChat
                  ? 'Coba gunakan kata kunci pencarian lainnya.'
                  : 'Mulai sapa rekan kerja Anda atau bagikan dokumen langsung di sini!'}
              </p>
            </div>
          ) : (
            filteredMessages.map((msg) => {
              const isMe = isMessageFromMe(msg);
              const displaySender =
                msg.sender_name && msg.sender_name.toUpperCase() === 'DESKTOP' && msg.ip_address && msg.ip_address !== '-'
                  ? `${msg.sender_name} (${msg.ip_address})`
                  : msg.sender_name;
              return (
                <div key={msg.id} className={`chat-msg-row ${isMe ? 'me' : 'other'}`}>
                  {!isMe && (
                    <div
                      className="chat-msg-avatar"
                      style={{ background: getAvatarGradient(displaySender) }}
                      onClick={() => handleMentionUser(displaySender)}
                      title={`Klik untuk @mention ${displaySender}`}
                    >
                      {getInitials(displaySender)}
                    </div>
                  )}

                  <div className="chat-msg-bubble-wrapper">
                    <div className="chat-msg-meta">
                      <span
                        className="chat-msg-sender"
                        onClick={() => handleMentionUser(displaySender)}
                      >
                        {isMe ? 'Anda (' + displaySender + ')' : displaySender}
                      </span>
                      <span className="chat-msg-time" title={msg.created_at}>
                        {msg.time_short || msg.created_at}
                      </span>
                    </div>

                    <div className={`chat-msg-bubble ${isMe ? 'bubble-me' : 'bubble-other'}`}>
                      {/* Reply Quote Block */}
                      {msg.reply_to_sender && (
                        <div className="chat-reply-quote">
                          <strong>↩ {msg.reply_to_sender}</strong>
                          <p>{msg.reply_to_text}</p>
                        </div>
                      )}

                      {/* Message Text */}
                      {msg.message && (
                        <div className="chat-msg-text">{msg.message}</div>
                      )}

                      {/* Shared File Attachment Card */}
                      {msg.attachment_name && (
                        <div className="chat-attachment-card">
                          <div className="chat-att-icon">📄</div>
                          <div className="chat-att-info">
                            <span className="chat-att-name" title={msg.attachment_name}>
                              {msg.attachment_name}
                            </span>
                            <span className="chat-att-meta">
                              {msg.attachment_path || '/Shared'} {msg.attachment_size ? `• ${msg.attachment_size}` : ''}
                            </span>
                          </div>
                          <div className="chat-att-actions">
                            <button
                              type="button"
                              className="chat-att-btn"
                              title="Unduh File Ini"
                              onClick={() => handleDownloadAttachment(msg.attachment_path, msg.attachment_name)}
                            >
                              <svg width="14" height="14" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                              </svg>
                              <span>Unduh</span>
                            </button>
                            {msg.attachment_path && onNavigateFolder && (
                              <button
                                type="button"
                                className="chat-att-btn secondary"
                                title="Buka Folder Lokasi File"
                                onClick={() => onNavigateFolder(msg.attachment_path)}
                              >
                                <span>Buka Folder</span>
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Hover Actions on Message */}
                    <div className="chat-msg-actions">
                      <button
                        type="button"
                        onClick={() => {
                          setReplyTo(msg);
                          if (chatInputRef.current) chatInputRef.current.focus();
                        }}
                        title="Balas Pesan"
                      >
                        ↩ Balas
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(msg.message || '');
                          showToast('Disalin', 'Pesan disalin ke clipboard', 'info');
                        }}
                        title="Salin Teks"
                      >
                        📋 Salin
                      </button>
                      {isMe && (
                        <button
                          type="button"
                          className="danger"
                          onClick={() => handleDeleteMessage(msg.id)}
                          title="Hapus Pesan"
                        >
                          🗑️ Hapus
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* File Picker Modal inside Chat */}
        {showFilePickerModal && (
          <div className="chat-file-picker-popover">
            <div className="chat-fp-header">
              <strong>Lampirkan Dokumen ke Chat</strong>
              <button type="button" onClick={() => setShowFilePickerModal(false)}>✕</button>
            </div>
            <div className="chat-fp-upload-box">
              <button
                type="button"
                className="btn-upload-from-pc"
                disabled={uploadingChatFile}
                onClick={() => directFileInputRef.current && directFileInputRef.current.click()}
              >
                <svg width="16" height="16" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
                </svg>
                <span>{uploadingChatFile ? 'Mengunggah...' : 'Upload File Baru dari Komputer'}</span>
              </button>
            </div>
            <div className="chat-fp-subtitle">
              Atau pilih dari folder aktif ({targetPath}):
            </div>
            <div className="chat-fp-list">
              {availableFilesInFolder.length === 0 ? (
                <div className="chat-fp-empty">Tidak ada file di folder ini.</div>
              ) : (
                availableFilesInFolder.slice(0, 30).map((f, idx) => (
                  <button
                    key={idx}
                    type="button"
                    className="chat-fp-item"
                    onClick={() => {
                      setAttachment({
                        name: f.name,
                        path: targetPath || '/Shared',
                        size_formatted: f.size_formatted,
                      });
                      setShowFilePickerModal(false);
                      if (chatInputRef.current) chatInputRef.current.focus();
                    }}
                  >
                    <span className="fp-item-name">📄 {f.name}</span>
                    <span className="fp-item-size">{f.size_formatted}</span>
                  </button>
                ))
              )}
            </div>
          </div>
        )}

        {/* Reply / Attachment Preview Banners above Input */}
        {(replyTo || attachment) && (
          <div className="chat-compose-previews">
            {replyTo && (
              <div className="compose-preview-item reply">
                <div>
                  <strong>Membalas {replyTo.sender_name}:</strong>
                  <span>{replyTo.message}</span>
                </div>
                <button type="button" onClick={() => setReplyTo(null)}>✕</button>
              </div>
            )}
            {attachment && (
              <div className="compose-preview-item attachment">
                <div>
                  <strong>📎 Lampiran File:</strong>
                  <span>{attachment.name} ({attachment.size_formatted || '-'})</span>
                </div>
                <button type="button" onClick={() => setAttachment(null)}>✕</button>
              </div>
            )}
          </div>
        )}

        {/* Quick Emoji Bar */}
        {showEmojiBar && (
          <div className="chat-emoji-bar">
            {QUICK_EMOJIS.map((em, i) => (
              <button
                key={i}
                type="button"
                className="emoji-btn"
                onClick={() => {
                  setInputText(prev => prev + em);
                  if (chatInputRef.current) chatInputRef.current.focus();
                }}
              >
                {em}
              </button>
            ))}
          </div>
        )}

        {/* Bottom Input Composer */}
        <form className="chat-input-area" onSubmit={handleSendMessage}>
          <button
            type="button"
            className={`chat-tool-btn ${showEmojiBar ? 'active' : ''}`}
            title="Sisipkan Emoji"
            onClick={() => setShowEmojiBar(!showEmojiBar)}
          >
            😊
          </button>

          <button
            type="button"
            className={`chat-tool-btn ${showFilePickerModal || attachment ? 'active' : ''}`}
            title="Lampirkan / Bagikan File ke Chat"
            onClick={() => setShowFilePickerModal(!showFilePickerModal)}
          >
            <svg width="18" height="18" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13" />
            </svg>
          </button>

          <textarea
            ref={chatInputRef}
            className="chat-textarea"
            rows="1"
            placeholder={`Ketik pesan sebagai ${userName || 'Anonim'}... (Enter untuk kirim)`}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={handleKeyDown}
          />

          <button
            type="submit"
            className="chat-send-btn"
            disabled={sending || (!inputText.trim() && !attachment)}
            title="Kirim Pesan (Enter)"
          >
            <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
            </svg>
          </button>
        </form>
      </div>
    </>
  );
}
