import React, { useState, useEffect, useRef } from 'react';
import ChatPanel from './ChatPanel';
import ActivityLogPanel from './ActivityLogPanel';
import OfficeEditor, { OFFICE_EXTENSIONS } from './OfficeEditor';

export default function App() {
  const [presets, setPresets] = useState([]);
  const [targetPath, setTargetPath] = useState('/Shared');
  const [presetValue, setPresetValue] = useState('/Shared');
  const [uploaderName, setUploaderName] = useState(() => {
    const saved = localStorage.getItem('last_uploader_name');
    const isCustom = localStorage.getItem('user_custom_name') === 'true';
    if (!saved || saved.toUpperCase() === 'DESKTOP' || saved.toUpperCase() === 'ANONIM' || !isCustom) {
      return '';
    }
    return saved;
  });
  const [clientIp, setClientIp] = useState('');
  const [deviceModel, setDeviceModel] = useState('');
  const [pathStatus, setPathStatus] = useState({ loading: true, exists: true, allowedToCreate: true, message: '' });
  
  const [selectedFiles, setSelectedFiles] = useState([]);
  // Files ticked in the explorer table for bulk download (by file name)
  const [checkedFiles, setCheckedFiles] = useState(() => new Set());
  const [overwrite, setOverwrite] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState({ percent: 0, speed: '-', eta: '-', text: '' });

  const [folderFiles, setFolderFiles] = useState([]);
  const [loadingFiles, setLoadingFiles] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [metrics, setMetrics] = useState({ totalFiles: 0, totalSize: '0 B' });

  const [toasts, setToasts] = useState([]);
  const [deleteModal, setDeleteModal] = useState({ isOpen: false, fileName: '' });
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  // Chat state
  const [chatOpen, setChatOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  // Online editing (ONLYOFFICE): enabled flag from the server and the file currently open in the editor
  const [officeEnabled, setOfficeEnabled] = useState(false);
  const [officeFile, setOfficeFile] = useState(null);
  const [chatExpanded, setChatExpanded] = useState(false);
  const [pendingChatAttachment, setPendingChatAttachment] = useState(null);
  const [onlineUsers, setOnlineUsers] = useState([]);
  const [unreadChatCount, setUnreadChatCount] = useState(0);

  const fileInputRef = useRef(null);
  const debounceTimerRef = useRef(null);

  // Load Presets & Detect Device/Computer/Phone Name on Mount
  useEffect(() => {
    const initPresetsAndIdentity = async () => {
      let detectedModel = '';
      try {
        if (navigator.userAgentData && navigator.userAgentData.getHighEntropyValues) {
          const hints = await navigator.userAgentData.getHighEntropyValues(['model', 'platform']);
          if (hints && hints.model) {
            detectedModel = hints.model;
            setDeviceModel(hints.model);
          }
        }
      } catch {}

      try {
        const query = detectedModel ? `?device_model=${encodeURIComponent(detectedModel)}` : '';
        const res = await fetch(`/api/presets${query}`);
        const data = await res.json();
        if (data.presets) {
          setPresets(data.presets);
          const savedPath = localStorage.getItem('last_target_display_path') || data.default_display_path || '/Shared';
          setTargetPath(savedPath);
          setPresetValue(savedPath);

          if (data.client_ip) {
            setClientIp(data.client_ip);
          }

          const savedName = localStorage.getItem('last_uploader_name');
          const isCustom = localStorage.getItem('user_custom_name') === 'true';
          if (data.default_uploader && (!savedName || savedName.toUpperCase() === 'DESKTOP' || savedName.toUpperCase() === 'ANONIM' || !isCustom)) {
            setUploaderName(data.default_uploader);
            localStorage.setItem('last_uploader_name', data.default_uploader);
          }
        }
      } catch (err) {
        console.error('Error fetching presets:', err);
      }
    };

    initPresetsAndIdentity();
  }, []);

  // Fetch Folder on targetPath change
  // Reset bulk-download selection when switching folders
  useEffect(() => {
    setCheckedFiles(new Set());
  }, [targetPath]);

  // Drop ticked names that no longer exist after a refresh / delete
  useEffect(() => {
    setCheckedFiles(prev => {
      if (prev.size === 0) return prev;
      const existing = new Set(folderFiles.filter(f => !f.is_dir).map(f => f.name));
      const next = new Set([...prev].filter(n => existing.has(n)));
      return next.size === prev.size ? prev : next;
    });
  }, [folderFiles]);

  useEffect(() => {
    if (!targetPath) return;
    clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = setTimeout(() => {
      fetchFolderDetails(targetPath);
    }, 300);
    return () => clearTimeout(debounceTimerRef.current);
  }, [targetPath]);

  const showToast = (title, message, type = 'info') => {
    const id = Date.now() + Math.random();
    setToasts(prev => [...prev, { id, title, message, type }]);
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 3500);
  };

  const fetchFolderDetails = async (path) => {
    setLoadingFiles(true);
    setPathStatus(prev => ({ ...prev, loading: true }));

    try {
      const res = await fetch(`/api/files?target_path=${encodeURIComponent(path)}`);
      const data = await res.json();
      setLoadingFiles(false);

      const isSharedPath = /^\/shared(\/|$)/i.test((path || '').trim().replace(/\\/g, '/'));
      if (data.exists) {
        setPathStatus({
          loading: false,
          exists: true,
          allowedToCreate: Boolean(data.allowed_to_create) && isSharedPath,
          message: 'Direktori Ditemukan & Siap'
        });
        setFolderFiles(data.files || []);
        setMetrics({ totalFiles: data.total_files || 0, totalSize: data.total_size_formatted || '0 B' });
      } else {
        const canCreate = Boolean(data.allowed_to_create) && isSharedPath;
        setPathStatus({
          loading: false,
          exists: false,
          allowedToCreate: canCreate,
          message: canCreate
            ? 'Folder Belum Ada di /Shared (Siap dibuat)'
            : 'Dilarang: Pembuatan folder hanya diizinkan di /Shared'
        });
        setFolderFiles([]);
        setMetrics({ totalFiles: 0, totalSize: '0 B' });
      }
    } catch (err) {
      setLoadingFiles(false);
      setPathStatus({ loading: false, exists: false, allowedToCreate: false, message: 'Gagal mengakses path' });
      showToast('Error', 'Gagal memindai direktori: ' + err.message, 'error');
    }
  };

  const handlePresetChange = (e) => {
    const val = e.target.value;
    setPresetValue(val);
    if (val !== 'CUSTOM') {
      setTargetPath(val);
      localStorage.setItem('last_target_display_path', val);
    }
  };

  const handlePathInputChange = (e) => {
    const val = e.target.value;
    setTargetPath(val);
    setPresetValue('CUSTOM');
    localStorage.setItem('last_target_display_path', val);
  };

  const handleUploaderChange = (e) => {
    const val = e.target.value;
    setUploaderName(val);
    localStorage.setItem('last_uploader_name', val);
    if (val.trim() && val.trim().toUpperCase() !== 'DESKTOP') {
      localStorage.setItem('user_custom_name', 'true');
    } else {
      localStorage.removeItem('user_custom_name');
    }
  };

  const handleSetUserNameDirect = (val, isManual = true) => {
    setUploaderName(val);
    localStorage.setItem('last_uploader_name', val);
    if (isManual && val.trim() && val.trim().toUpperCase() !== 'DESKTOP') {
      localStorage.setItem('user_custom_name', 'true');
    }
  };

  const handleShareFileToChat = (file) => {
    setPendingChatAttachment({
      name: file.name,
      path: targetPath || '/Shared',
      size_formatted: file.size_formatted,
    });
    setChatOpen(true);
    showToast('Lampiran Chat', `File '${file.name}' siap dikirim ke ruang obrolan.`, 'info');
  };

  const handleCreateFolder = async () => {
    const cleanTarget = (targetPath || '').trim().replace(/\\/g, '/');
    if (!/^\/shared\/.+/i.test(cleanTarget) || cleanTarget.includes('..') || cleanTarget.includes(':')) {
      showToast('Dilarang', 'Pembuatan folder baru hanya diizinkan di dalam /Shared (contoh: /Shared/NamaFolder). Tidak diizinkan di C:/, C:/Software, dll.', 'error');
      return;
    }
    try {
      const res = await fetch('/api/create-folder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target_path: targetPath, user_name: uploaderName })
      });
      const data = await res.json();
      if (data.success) {
        showToast('Sukses', data.message, 'success');
        fetchFolderDetails(targetPath);
      } else {
        showToast('Dilarang / Gagal', data.message, 'error');
      }
    } catch (err) {
      showToast('Error', err.message, 'error');
    }
  };

  const handleOpenExplorer = async () => {
    try {
      const res = await fetch('/api/open-folder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target_path: targetPath, user_name: uploaderName })
      });
      const data = await res.json();
      if (data.success) {
        showToast('File Explorer', data.message, 'success');
      } else {
        showToast('Perhatian', data.message, 'info');
      }
    } catch (err) {
      showToast('Error', err.message, 'error');
    }
  };

  const handleCopyPath = (text) => {
    navigator.clipboard.writeText(text).then(() => {
      showToast('Disalin', 'Path disalin ke clipboard: ' + text, 'info');
    }).catch(() => {
      showToast('Gagal', 'Tidak dapat menyalin ke clipboard', 'error');
    });
  };

  const triggerFileDialog = (e) => {
    if (e && e.stopPropagation) {
      e.stopPropagation();
    }
    if (fileInputRef.current) {
      fileInputRef.current.click();
    }
  };

  const addFilesToQueue = (files) => {
    // Crucial: Ensure files is a detached JavaScript array, not a live DOM FileList
    const filesArray = Array.isArray(files) ? files : Array.from(files || []);
    if (!filesArray || filesArray.length === 0) return;

    let addedCount = 0;
    setSelectedFiles(prev => {
      const existingKeys = new Set(prev.map(f => f.name + '___' + f.size));
      const next = [...prev];
      for (const f of filesArray) {
        const key = f.name + '___' + f.size;
        if (!existingKeys.has(key)) {
          existingKeys.add(key);
          next.push(f);
          addedCount++;
        }
      }
      return next;
    });

    showToast('File Dipilih', `${filesArray.length} file siap diunggah. Klik tombol 'Upload' untuk memulai.`, 'info');
  };

  const handleFileSelect = (e) => {
    try {
      if (e.target && e.target.files && e.target.files.length > 0) {
        // Crucial: Copy files into a JS array BEFORE clearing e.target.value!
        const filesArray = Array.from(e.target.files);
        e.target.value = '';
        addFilesToQueue(filesArray);
      }
    } catch (err) {
      console.error('File selection error:', err);
    }
  };

  const removeFileFromQueue = (index) => {
    setSelectedFiles(prev => prev.filter((_, i) => i !== index));
  };

  const sendSingleChunk = (formData, onChunkProgress) => {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/upload-chunk', true);

      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && onChunkProgress) {
          onChunkProgress(e.loaded);
        }
      };

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            const res = JSON.parse(xhr.responseText);
            if (res.success) {
              resolve(res);
            } else {
              reject(new Error(res.message || 'Gagal mengunggah potongan file.'));
            }
          } catch {
            reject(new Error('Gagal memproses respon server.'));
          }
        } else {
          let msg = 'HTTP ' + xhr.status;
          try {
            const r = JSON.parse(xhr.responseText);
            if (r.message) msg = r.message;
          } catch {}
          reject(new Error(msg));
        }
      };

      xhr.onerror = () => {
        reject(new Error('Koneksi terputus saat mengirim potongan file.'));
      };

      xhr.send(formData);
    });
  };

  const handleUpload = async () => {
    if (selectedFiles.length === 0) return;
    if (!pathStatus.exists && !pathStatus.allowedToCreate) {
      showToast('Dilarang', 'Folder tujuan belum ada di disk, dan pembuatan folder baru di luar penyimpanan aplikasi tidak diizinkan.', 'error');
      return;
    }

    setUploading(true);
    setProgress({ percent: 0, speed: '-', eta: '-', text: 'Menyiapkan berkas...' });

    const CHUNK_SIZE = 20 * 1024 * 1024; // 20 MB per chunk for reliable 4GB+ large video uploads
    const totalBytesAllFiles = selectedFiles.reduce((acc, f) => acc + f.size, 0);
    let completedBytesBeforeCurrentChunk = 0;
    const startTime = Date.now();
    const finalUploader = uploaderName.trim() || 'Anonim';

    let uploadedCount = 0;
    const errors = [];

    for (let fIdx = 0; fIdx < selectedFiles.length; fIdx++) {
      const file = selectedFiles[fIdx];
      const totalChunks = Math.max(1, Math.ceil(file.size / CHUNK_SIZE));
      const uploadId = Date.now().toString(36) + '_' + Math.random().toString(36).substring(2, 8);
      let resolvedFilename = '';
      let fileFailed = false;

      for (let cIdx = 0; cIdx < totalChunks; cIdx++) {
        const offset = cIdx * CHUNK_SIZE;
        const end = Math.min(offset + CHUNK_SIZE, file.size);
        const chunkBlob = file.slice(offset, end);

        let attempt = 0;
        let chunkSuccess = false;
        let lastErr = null;

        while (attempt < 3 && !chunkSuccess) {
          attempt++;
          const formData = new FormData();
          formData.append('target_path', targetPath);
          formData.append('uploader_name', finalUploader);
          formData.append('overwrite', overwrite ? 'true' : 'false');
          formData.append('filename', file.name);
          if (resolvedFilename) {
            formData.append('resolved_filename', resolvedFilename);
          }
          formData.append('upload_id', uploadId);
          formData.append('chunk_index', String(cIdx));
          formData.append('total_chunks', String(totalChunks));
          formData.append('offset', String(offset));
          formData.append('total_size', String(file.size));
          formData.append('chunk', chunkBlob, file.name);

          try {
            const res = await sendSingleChunk(formData, (chunkLoaded) => {
              const currentLoaded = Math.min(totalBytesAllFiles, completedBytesBeforeCurrentChunk + chunkLoaded);
              const percent = totalBytesAllFiles > 0 ? Math.round((currentLoaded / totalBytesAllFiles) * 100) : 100;
              const elapsedSec = (Date.now() - startTime) / 1000;
              let speed = '-';
              let eta = '-';

              if (elapsedSec > 0.2) {
                const speedBps = currentLoaded / elapsedSec;
                speed = (speedBps / (1024 * 1024)).toFixed(2) + ' MB/s';
                const remainingBytes = Math.max(0, totalBytesAllFiles - currentLoaded);
                const etaSec = speedBps > 0 ? Math.round(remainingBytes / speedBps) : 0;
                eta = etaSec > 0 ? `Sisa waktu: ~${etaSec} dtk` : 'Menyelesaikan...';
              }

              setProgress({
                percent,
                speed,
                eta,
                text: `Mengirim (${fIdx + 1}/${selectedFiles.length}): ${formatBytes(currentLoaded)} / ${formatBytes(totalBytesAllFiles)}`
              });
            });

            if (res.resolved_filename) {
              resolvedFilename = res.resolved_filename;
            }
            chunkSuccess = true;
            completedBytesBeforeCurrentChunk += (end - offset);
          } catch (err) {
            lastErr = err;
            if (attempt < 3) {
              await new Promise(r => setTimeout(r, 800 * attempt));
            }
          }
        }

        if (!chunkSuccess) {
          fileFailed = true;
          errors.push(`${file.name}: ${lastErr ? lastErr.message : 'Gagal upload'}`);
          break;
        }
      }

      if (!fileFailed) {
        uploadedCount++;
      }
    }

    setUploading(false);

    if (uploadedCount > 0) {
      const msg = `${uploadedCount} file berhasil diupload oleh ${finalUploader}.` + (errors.length > 0 ? ` (${errors.length} gagal)` : '');
      showToast('Berhasil', msg, 'success');
      setSelectedFiles([]);
      fetchFolderDetails(targetPath);
    } else if (errors.length > 0) {
      showToast('Gagal Upload', errors[0], 'error');
    }
  };

  const handleDownload = (fileName) => {
    const url = `/api/download?target_path=${encodeURIComponent(targetPath)}&filename=${encodeURIComponent(fileName)}&user=${encodeURIComponent(uploaderName || '')}`;
    window.location.href = url;
  };

  useEffect(() => {
    fetch('/api/office/status')
      .then(r => (r.ok ? r.json() : null))
      .then(d => setOfficeEnabled(!!d?.enabled))
      .catch(() => setOfficeEnabled(false));
  }, []);

  const closeOfficeEditor = (mayHaveChanged) => {
    setOfficeFile(null);
    fetchFolderDetails(targetPath);
    // The Document Server saves about 10 s after the last editor closes; refresh again after that.
    if (mayHaveChanged) setTimeout(() => fetchFolderDetails(targetPath), 12000);
  };

  const toggleChecked = (fileName) => {
    setCheckedFiles(prev => {
      const next = new Set(prev);
      if (next.has(fileName)) next.delete(fileName);
      else next.add(fileName);
      return next;
    });
  };

  const handleBulkDownload = () => {
    const names = [...checkedFiles];
    if (names.length === 0) return;
    if (names.length === 1) {
      handleDownload(names[0]);
      return;
    }
    // Submit a real form so the browser streams the ZIP straight to disk (works for very large files)
    const form = document.createElement('form');
    form.method = 'POST';
    form.action = '/api/download-zip';
    form.style.display = 'none';
    const addField = (name, value) => {
      const input = document.createElement('input');
      input.type = 'hidden';
      input.name = name;
      input.value = value;
      form.appendChild(input);
    };
    addField('target_path', targetPath);
    addField('user', uploaderName || '');
    names.forEach(n => addField('filenames', n));
    document.body.appendChild(form);
    form.submit();
    document.body.removeChild(form);
    showToast('Unduh Massal', `Menyiapkan ZIP berisi ${names.length} file...`, 'info');
  };

  const promptDelete = (fileName) => {
    setDeleteModal({ isOpen: true, fileName });
  };

  const confirmDelete = async () => {
    const fileName = deleteModal.fileName;
    setDeleteModal({ isOpen: false, fileName: '' });

    try {
      const res = await fetch('/api/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target_path: targetPath, filename: fileName, user_name: uploaderName })
      });
      const data = await res.json();
      if (data.success) {
        showToast('Dihapus', data.message, 'success');
        fetchFolderDetails(targetPath);
      } else {
        showToast('Gagal', data.message, 'error');
      }
    } catch (err) {
      showToast('Error', err.message, 'error');
    }
  };

  const confirmBulkDelete = async () => {
    const names = [...checkedFiles];
    setBulkDeleteOpen(false);
    if (names.length === 0) return;
    setBulkDeleting(true);
    try {
      const res = await fetch('/api/delete-bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target_path: targetPath, filenames: names, user_name: uploaderName })
      });
      const data = await res.json();
      const failed = data.failed || [];
      if (data.success) {
        showToast(failed.length ? 'Sebagian Terhapus' : 'Dihapus', data.message, failed.length ? 'info' : 'success');
      } else {
        showToast('Gagal', data.message || 'Tidak ada file yang terhapus', 'error');
      }
      // Keep only the files that failed ticked, so the user can retry them
      setCheckedFiles(new Set(failed.map(f => f.filename)));
      fetchFolderDetails(targetPath);
    } catch (err) {
      showToast('Error', err.message, 'error');
    } finally {
      setBulkDeleting(false);
    }
  };

  const filteredFiles = folderFiles.filter(f => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return f.name.toLowerCase().includes(q) || (f.uploader_name && f.uploader_name.toLowerCase().includes(q));
  });

  const selectableFiles = filteredFiles.filter(f => !f.is_dir);
  const allVisibleChecked = selectableFiles.length > 0 && selectableFiles.every(f => checkedFiles.has(f.name));
  const someVisibleChecked = selectableFiles.some(f => checkedFiles.has(f.name));

  const toggleCheckAll = () => {
    setCheckedFiles(prev => {
      const next = new Set(prev);
      if (allVisibleChecked) selectableFiles.forEach(f => next.delete(f.name));
      else selectableFiles.forEach(f => next.add(f.name));
      return next;
    });
  };

  function formatBytes(bytes) {
    if (bytes <= 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  }

  function getBadgeClass(ext, isDir) {
    if (isDir) return 'ext-folder';
    if (['xlsx', 'xls'].includes(ext)) return 'ext-xlsx';
    if (['csv'].includes(ext)) return 'ext-csv';
    if (['pdf'].includes(ext)) return 'ext-pdf';
    if (['doc', 'docx'].includes(ext)) return 'ext-doc';
    if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) return 'ext-zip';
    if (['sql', 'py', 'php', 'js', 'json', 'java'].includes(ext)) return 'ext-sql';
    return 'ext-other';
  }

  return (
    <>
      <div className="ambient-glow glow-1"></div>
      <div className="ambient-glow glow-2"></div>

      <input
        id="main-file-input"
        type="file"
        ref={fileInputRef}
        multiple
        style={{ position: 'fixed', top: '-10000px', left: '-10000px', opacity: 0, pointerEvents: 'none' }}
        onChange={handleFileSelect}
      />

      <div className="app-container">
        {/* Header */}
        <header>
          <div className="brand-section">
            <div className="brand-icon">
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
              </svg>
            </div>
            <div className="brand-title">
              <h1>Share Document</h1>
              <p>Sistem Upload, Manajemen Dokumen & Kolaborasi Tim</p>
            </div>
          </div>

          <div className="header-right-actions">
            <div className="header-online-pill" title={onlineUsers.map(u => `${u.name} (${u.ip})`).join(', ') || 'Pengguna aktif'}>
              <span className="online-dot"></span>
              <span><strong>{onlineUsers.length || 1}</strong> Online</span>
            </div>

            <div className="header-user-pill">
              <span>👤 {uploaderName || 'Anonim'}</span>
            </div>

            <button
              type="button"
              className="btn-header-chat"
              onClick={() => setActivityOpen(true)}
              title="Lihat log aktivitas: siapa upload, download, dan hapus file"
            >
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
              </svg>
              <span>Log Aktivitas</span>
            </button>

            <button
              type="button"
              className={`btn-header-chat ${chatOpen ? 'active' : ''}`}
              onClick={() => setChatOpen(!chatOpen)}
            >
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
              </svg>
              <span>{chatOpen ? 'Tutup Chat' : 'Ruang Chat'}</span>
              {!chatOpen && unreadChatCount > 0 && (
                <span className="header-chat-badge">{unreadChatCount}</span>
              )}
            </button>
          </div>
        </header>

        {/* Main Grid */}
        <div className="main-grid">
          {/* Left Column: Target & Upload */}
          <div className="left-col">
            {/* Target Directory Card */}
            <div className="glass-card" style={{ marginBottom: '24px' }}>
              <div className="card-header">
                <div className="card-title">
                  <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" />
                  </svg>
                  <span>Target Direktori</span>
                </div>
              </div>

              {/* Presets */}
              <div className="form-group">
                <label className="form-label">
                  <span>Pilih Preset Folder</span>
                  <span style={{ fontSize: '0.72rem', color: 'var(--cyan)' }}>Pintas Cepat</span>
                </label>
                <select className="form-select" value={presetValue} onChange={handlePresetChange}>
                  <optgroup label="Folder Penyimpanan Aplikasi">
                    {presets.filter(p => p.group === 'Penyimpanan Aplikasi').map((p, idx) => (
                      <option key={idx} value={p.display_path}>{p.label}</option>
                    ))}
                  </optgroup>
                  <optgroup label="Workspace & Lokasi Eksternal">
                    {presets.filter(p => p.group === 'Workspace & Lokasi Lain' || p.group === 'Workspace & Lokasi Eksternal').map((p, idx) => (
                      <option key={idx} value={p.display_path}>{p.label}</option>
                    ))}
                  </optgroup>
                  <option value="CUSTOM">-- Kustom Path Lainnya (Ketik Manual) --</option>
                </select>
              </div>

              {/* Custom Path Input */}
              <div className="form-group">
                <label className="form-label">
                  <span>Path Tujuan (Fleksibel)</span>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-subtle)' }}>Buat Folder Hanya di /Shared</span>
                </label>
                <input
                  type="text"
                  className="form-input font-mono"
                  value={targetPath}
                  placeholder="Contoh: /Shared atau /Shared/FolderBaru"
                  onChange={handlePathInputChange}
                />

                <div className="path-status-container">
                  <div className={`status-badge ${pathStatus.loading ? 'status-ready' : pathStatus.exists ? 'status-ready' : pathStatus.allowedToCreate ? 'status-missing' : 'status-forbidden'}`}>
                    {pathStatus.loading && <span className="spinner"></span>}
                    <span>{pathStatus.loading ? 'Memeriksa path...' : pathStatus.message}</span>
                  </div>

                  <div className="path-actions-row">
                    {!pathStatus.exists && pathStatus.allowedToCreate && (
                      <button type="button" className="btn-icon-text btn-success" onClick={handleCreateFolder}>
                        <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 6v6m0 0v6m0-6h6m-6 0H6" />
                        </svg>
                        <span>Buat Folder</span>
                      </button>
                    )}
                    <button type="button" className="btn-icon-text" onClick={() => handleCopyPath(targetPath)}>
                      <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                      </svg>
                      <span>Salin</span>
                    </button>
                    <button type="button" className="btn-icon-text" onClick={handleOpenExplorer}>
                      <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                      </svg>
                      <span>Explorer</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Upload Document Card */}
            <div className="glass-card">
              <div className="card-header">
                <div className="card-title">
                  <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
                  </svg>
                  <span>Upload Dokumen</span>
                </div>
              </div>

              {/* Uploader Name Input */}
              <div className="form-group">
                <label className="form-label">
                  <span>Nama Pengunggah (Diunggah Oleh)</span>
                  <span style={{ fontSize: '0.72rem', color: 'var(--cyan)' }}>Identitas Pengunggah</span>
                </label>
                <div className="uploader-input-wrapper">
                  <svg className="uploader-input-icon" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                  </svg>
                  <input
                    type="text"
                    className="form-input with-left-icon"
                    placeholder="Masukkan nama Anda (misal: Budi / Tim Finance)"
                    value={uploaderName}
                    onChange={handleUploaderChange}
                  />
                </div>
              </div>

              {/* Dropzone */}
              <div
                className={`dropzone ${dragOver ? 'dragover' : ''}`}
                onClick={triggerFileDialog}
                onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setDragOver(true); }}
                onDragLeave={(e) => { e.preventDefault(); e.stopPropagation(); setDragOver(false); }}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setDragOver(false);
                  if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                    const filesArray = Array.from(e.dataTransfer.files);
                    addFilesToQueue(filesArray);
                  }
                }}
              >
                <div className="dropzone-icon-wrapper">
                  <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
                  </svg>
                </div>
                <div className="dropzone-text">
                  <h3>Tarik & Lepas File ke Sini</h3>
                  <p>atau klik area ini untuk memunculkan dialog file</p>
                </div>
                <label
                  htmlFor="main-file-input"
                  className="btn-browse-trigger"
                  onClick={(e) => e.stopPropagation()}
                >
                  <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4" />
                  </svg>
                  <span>Pilih File Dari Komputer</span>
                </label>
                <div className="dropzone-types">
                  <span className="type-chip">.CSV</span>
                  <span className="type-chip">.XLSX</span>
                  <span className="type-chip">.PDF</span>
                  <span className="type-chip">.DOCX</span>
                  <span className="type-chip">.ZIP</span>
                  <span className="type-chip">.SQL</span>
                  <span className="type-chip">Semua Format</span>
                </div>
              </div>

              {/* Overwrite Toggle */}
              <div className="toggle-group">
                <div className="toggle-label">
                  <strong>Timpa File Yang Ada (Overwrite)</strong>
                  <span>Jika dinonaktifkan, nama file akan otomatis ditambah akhiran (1), (2), dst.</span>
                </div>
                <label className="switch">
                  <input
                    type="checkbox"
                    checked={overwrite}
                    onChange={(e) => setOverwrite(e.target.checked)}
                  />
                  <span className="slider"></span>
                </label>
              </div>

              {/* Queue List */}
              {selectedFiles.length > 0 && (
                <div className="queue-container">
                  <div className="queue-header">
                    <span>File Siap Upload ({selectedFiles.length})</span>
                    <button type="button" className="btn-icon-text" style={{ padding: '2px 8px', fontSize: '0.7rem' }} onClick={() => setSelectedFiles([])}>
                      Kosongkan
                    </button>
                  </div>
                  <div className="queue-list">
                    {selectedFiles.map((file, idx) => (
                      <div className="queue-item" key={idx}>
                        <div className="queue-item-info">
                          <span className="queue-item-name">{file.name}</span>
                          <span className="queue-item-size">({formatBytes(file.size)})</span>
                        </div>
                        <button type="button" className="btn-remove-queue" onClick={() => removeFileFromQueue(idx)}>
                          <svg width="14" height="14" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                          </svg>
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Main Action Button */}
              <button
                type="button"
                className="btn-primary-action"
                disabled={uploading}
                onClick={selectedFiles.length > 0 ? handleUpload : triggerFileDialog}
                style={{
                  background: selectedFiles.length > 0
                    ? 'linear-gradient(135deg, #10b981, #059669)'
                    : 'linear-gradient(135deg, #6366f1, #4f46e5)',
                  boxShadow: selectedFiles.length > 0
                    ? '0 6px 20px rgba(16, 185, 129, 0.4)'
                    : 'none'
                }}
              >
                <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
                </svg>
                <span>
                  {uploading
                    ? 'Mengunggah...'
                    : selectedFiles.length > 0
                    ? `Upload ${selectedFiles.length} File Sekarang ke Direktori`
                    : 'Pilih File Dari Komputer'}
                </span>
              </button>

              {/* Progress Section */}
              {uploading && (
                <div className="progress-section">
                  <div className="progress-stats">
                    <span>{progress.text}</span>
                    <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--cyan)' }}>
                      {progress.percent}%
                    </span>
                  </div>
                  <div className="progress-bar-track">
                    <div className="progress-bar-fill" style={{ width: `${progress.percent}%` }}></div>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '6px', fontSize: '0.72rem', color: 'var(--text-subtle)' }}>
                    <span>{progress.speed}</span>
                    <span>{progress.eta}</span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right Column: File Explorer Table */}
          <div className="right-col">
            <div className="glass-card">
              <div className="explorer-header">
                <div className="card-title">
                  <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                  </svg>
                  <span>Daftar File di Folder Tujuan</span>
                </div>
                <div className="explorer-metrics">
                  <div className="metric-pill">Total: <strong>{metrics.totalFiles}</strong> file</div>
                  <div className="metric-pill">Ukuran: <strong>{metrics.totalSize}</strong></div>
                </div>
              </div>

              {/* Controls */}
              <div className="explorer-controls">
                <div className="search-box">
                  <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                  </svg>
                  <input
                    type="text"
                    placeholder="Cari file di folder ini..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                </div>
                <button
                  type="button"
                  className="btn-icon-text"
                  style={{ padding: '9px 14px', fontSize: '0.8rem' }}
                  onClick={() => { fetchFolderDetails(targetPath); showToast('Info', 'Memperbarui daftar file...', 'info'); }}
                >
                  <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                  </svg>
                  <span>Muat Ulang</span>
                </button>
                {checkedFiles.size > 0 && (
                  <>
                    <button
                      type="button"
                      className="btn-icon-text btn-bulk-download"
                      style={{ padding: '9px 14px', fontSize: '0.8rem' }}
                      onClick={handleBulkDownload}
                      title={checkedFiles.size > 1 ? 'Unduh semua file terpilih sebagai satu file ZIP' : 'Unduh file terpilih'}
                    >
                      <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                      </svg>
                      <span>Unduh Terpilih ({checkedFiles.size})</span>
                    </button>
                    <button
                      type="button"
                      className="btn-icon-text btn-bulk-delete"
                      style={{ padding: '9px 14px', fontSize: '0.8rem' }}
                      onClick={() => setBulkDeleteOpen(true)}
                      disabled={bulkDeleting}
                      title="Hapus semua file terpilih"
                    >
                      <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                      </svg>
                      <span>{bulkDeleting ? 'Menghapus...' : `Hapus Terpilih (${checkedFiles.size})`}</span>
                    </button>
                    <button
                      type="button"
                      className="btn-icon-text"
                      style={{ padding: '9px 12px', fontSize: '0.8rem' }}
                      onClick={() => setCheckedFiles(new Set())}
                      title="Batalkan semua pilihan"
                    >
                      <span>✕ Batal</span>
                    </button>
                  </>
                )}
              </div>

              {/* Table */}
              <div className="table-wrapper">
                <table className="files-table">
                  <thead>
                    <tr>
                      <th className="check-col">
                        <input
                          type="checkbox"
                          className="file-checkbox"
                          title={allVisibleChecked ? 'Batalkan pilih semua' : 'Pilih semua file'}
                          checked={allVisibleChecked}
                          ref={el => { if (el) el.indeterminate = someVisibleChecked && !allVisibleChecked; }}
                          disabled={selectableFiles.length === 0}
                          onChange={toggleCheckAll}
                        />
                      </th>
                      <th>Nama File / Dokumen</th>
                      <th>Ukuran</th>
                      <th>Diunggah Oleh</th>
                      <th>Tanggal Modifikasi</th>
                      <th style={{ textAlign: 'right' }}>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loadingFiles ? (
                      <tr>
                        <td colSpan="6">
                          <div className="empty-state">
                            <span className="spinner" style={{ width: '24px', height: '24px', marginBottom: '12px' }}></span>
                            <h4>Memindai isi folder...</h4>
                          </div>
                        </td>
                      </tr>
                    ) : filteredFiles.length === 0 ? (
                      <tr>
                        <td colSpan="6">
                          <div className="empty-state">
                            <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M5 19a2 2 0 01-2-2V7a2 2 0 012-2h4l2 2h4a2 2 0 012 2v1M5 19h14a2 2 0 002-2v-5a2 2 0 00-2-2H9a2 2 0 00-2 2v5a2 2 0 01-2 2z" />
                            </svg>
                            <h4>{searchQuery ? 'Tidak ada file yang cocok dengan pencarian' : 'Folder ini masih kosong'}</h4>
                            <p>{searchQuery ? 'Coba kata kunci pencarian yang lain' : 'Gunakan tombol atau dropzone di samping untuk memilih file'}</p>
                          </div>
                        </td>
                      </tr>
                    ) : (
                      filteredFiles.map((file, idx) => {
                        const badgeClass = getBadgeClass(file.extension, file.is_dir);
                        const iconLabel = file.is_dir ? 'DIR' : (file.extension ? file.extension.toUpperCase().substring(0, 4) : 'FILE');
                        const isSubDir = file.is_dir;

                        return (
                          <tr key={idx} className={!isSubDir && checkedFiles.has(file.name) ? 'row-checked' : ''}>
                            <td className="check-col">
                              {!isSubDir && (
                                <input
                                  type="checkbox"
                                  className="file-checkbox"
                                  checked={checkedFiles.has(file.name)}
                                  onChange={() => toggleChecked(file.name)}
                                  title="Pilih untuk unduh massal"
                                />
                              )}
                            </td>
                            <td>
                              <div className="file-cell">
                                <div className={`file-icon-badge ${badgeClass}`}>{iconLabel}</div>
                                <div className="file-name-meta">
                                  <span className="file-name-text" title={file.name}>{file.name}</span>
                                </div>
                              </div>
                            </td>
                            <td className="file-size-cell">{file.size_formatted}</td>
                            <td>
                              {isSubDir ? (
                                <span style={{ color: 'var(--text-subtle)' }}>-</span>
                              ) : file.uploader_name && file.uploader_name !== '-' ? (
                                <span className="uploader-badge">👤 {file.uploader_name}</span>
                              ) : (
                                <span style={{ color: 'var(--text-subtle)' }}>-</span>
                              )}
                            </td>
                            <td className="file-time-meta">{file.modified_formatted}</td>
                            <td className="actions-cell">
                              {!isSubDir ? (
                                <>
                                  {officeEnabled && OFFICE_EXTENSIONS.has((file.extension || '').toLowerCase()) && (
                                    <button
                                      type="button"
                                      className="btn-table-action btn-office-edit"
                                      title="Edit Online (bisa diedit bersama-sama)"
                                      onClick={() => setOfficeFile(file)}
                                    >
                                      <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                                      </svg>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    className="btn-table-action btn-chat-share"
                                    title="Bagikan File Ini ke Chat"
                                    onClick={() => handleShareFileToChat(file)}
                                  >
                                    <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
                                    </svg>
                                  </button>
                                  <button
                                    type="button"
                                    className="btn-table-action btn-download"
                                    title="Unduh File"
                                    onClick={() => handleDownload(file.name)}
                                  >
                                    <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                                    </svg>
                                  </button>
                                  <button
                                    type="button"
                                    className="btn-table-action"
                                    title="Salin Path"
                                    onClick={() => handleCopyPath(`${targetPath}/${file.name}`)}
                                  >
                                    <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                                    </svg>
                                  </button>
                                  <button
                                    type="button"
                                    className="btn-table-action btn-delete"
                                    title="Hapus File"
                                    onClick={() => promptDelete(file.name)}
                                  >
                                    <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                    </svg>
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  className="btn-table-action"
                                  title="Buka Subfolder Ini"
                                  onClick={() => {
                                    const sep = targetPath.startsWith('/') ? '/' : '\\';
                                    const cleanBase = targetPath.endsWith('/') || targetPath.endsWith('\\') ? targetPath.slice(0, -1) : targetPath;
                                    setTargetPath(cleanBase + sep + file.name);
                                    setPresetValue('CUSTOM');
                                  }}
                                >
                                  <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M14 5l7 7m0 0l-7 7m7-7H3" />
                                  </svg>
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Bulk Delete Modal */}
      {bulkDeleteOpen && (
        <div className="modal-overlay">
          <div className="modal-box">
            <h3 className="modal-title">Hapus {checkedFiles.size} File?</h3>
            <p className="modal-desc">
              File berikut akan dihapus secara permanen dari direktori dan tidak bisa dikembalikan:
            </p>
            <ul className="bulk-delete-list">
              {[...checkedFiles].map(name => (
                <li key={name} title={name}>{name}</li>
              ))}
            </ul>
            <div className="modal-actions">
              <button
                type="button"
                className="btn-modal btn-cancel"
                onClick={() => setBulkDeleteOpen(false)}
              >
                Batal
              </button>
              <button type="button" className="btn-modal btn-danger" onClick={confirmBulkDelete}>
                Ya, Hapus {checkedFiles.size} File
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Modal */}
      {deleteModal.isOpen && (
        <div className="modal-overlay">
          <div className="modal-box">
            <h3 className="modal-title">Hapus Dokumen?</h3>
            <p className="modal-desc">
              Apakah Anda yakin ingin menghapus '{deleteModal.fileName}' secara permanen dari direktori?
            </p>
            <div className="modal-actions">
              <button
                type="button"
                className="btn-modal btn-cancel"
                onClick={() => setDeleteModal({ isOpen: false, fileName: '' })}
              >
                Batal
              </button>
              <button type="button" className="btn-modal btn-danger" onClick={confirmDelete}>
                Ya, Hapus
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Activity Log */}
      <ActivityLogPanel isOpen={activityOpen} onClose={() => setActivityOpen(false)} />

      {officeFile && (
        <OfficeEditor
          file={officeFile}
          targetPath={targetPath}
          userName={uploaderName}
          onClose={closeOfficeEditor}
        />
      )}

      {/* Live Chat Panel */}
      <ChatPanel
        isOpen={chatOpen}
        onToggleOpen={() => setChatOpen(!chatOpen)}
        isExpanded={chatExpanded}
        onToggleExpand={() => setChatExpanded(!chatExpanded)}
        userName={uploaderName}
        clientIp={clientIp}
        deviceModel={deviceModel}
        onUserNameChange={handleSetUserNameDirect}
        targetPath={targetPath}
        folderFiles={folderFiles}
        onNavigateFolder={(path) => {
          setTargetPath(path);
          setPresetValue('CUSTOM');
          localStorage.setItem('last_target_display_path', path);
        }}
        onUploadComplete={() => fetchFolderDetails(targetPath)}
        pendingAttachment={pendingChatAttachment}
        onClearPendingAttachment={() => setPendingChatAttachment(null)}
        showToast={showToast}
        onOnlineUsersUpdate={setOnlineUsers}
        onUnreadChange={setUnreadChatCount}
      />

      {/* Toasts */}
      <div className="toast-container">
        {toasts.map(t => (
          <div key={t.id} className={`toast ${t.type}`}>
            {t.type === 'success' ? (
              <svg width="20" height="20" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
              </svg>
            ) : t.type === 'error' ? (
              <svg width="20" height="20" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
              </svg>
            ) : (
              <svg width="20" height="20" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            )}
            <div>
              <strong style={{ display: 'block', fontSize: '0.85rem', color: '#ffffff' }}>{t.title}</strong>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{t.message}</span>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
