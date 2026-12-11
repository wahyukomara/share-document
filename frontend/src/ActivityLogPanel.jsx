import React, { useState, useEffect, useCallback } from 'react';

const ACTION_META = {
  UPLOAD: { label: 'Upload', icon: '⬆️', cls: 'act-upload' },
  DOWNLOAD: { label: 'Download', icon: '⬇️', cls: 'act-download' },
  DOWNLOAD_ZIP: { label: 'Download ZIP', icon: '🗜️', cls: 'act-download' },
  DELETE: { label: 'Hapus', icon: '🗑️', cls: 'act-delete' },
  CREATE_FOLDER: { label: 'Buat Folder', icon: '📁', cls: 'act-folder' },
  OPEN_FOLDER: { label: 'Buka Folder', icon: '📂', cls: 'act-folder' },
  OPEN_ONLINE: { label: 'Buka Online', icon: '📝', cls: 'act-online' },
  EDIT_ONLINE: { label: 'Simpan Online', icon: '💾', cls: 'act-online' },
};

const FILTERS = [
  { value: 'ALL', label: 'Semua' },
  { value: 'UPLOAD', label: 'Upload' },
  { value: 'DOWNLOAD', label: 'Download' },
  { value: 'DOWNLOAD_ZIP', label: 'Download ZIP' },
  { value: 'DELETE', label: 'Hapus' },
  { value: 'CREATE_FOLDER', label: 'Buat Folder' },
  { value: 'OPEN_FOLDER', label: 'Buka Folder' },
  { value: 'OPEN_ONLINE', label: 'Buka Online' },
  { value: 'EDIT_ONLINE', label: 'Simpan Online' },
];

function formatBytes(bytes) {
  if (bytes === null || bytes === undefined) return '-';
  if (bytes <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

export default function ActivityLogPanel({ isOpen, onClose }) {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [actionFilter, setActionFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 350);
    return () => clearTimeout(t);
  }, [search]);

  const fetchLogs = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const params = new URLSearchParams({ limit: '500', action: actionFilter });
      if (debouncedSearch.trim()) params.set('q', debouncedSearch.trim());
      const res = await fetch(`/api/activity?${params.toString()}`);
      const data = await res.json();
      if (data.success) {
        setLogs(data.logs || []);
        setError(data.db_available === false ? 'Database tidak tersedia: log disimpan ke file .activity_log.txt di folder Shared.' : '');
      } else {
        setError(data.message || 'Gagal memuat log aktivitas');
      }
    } catch (err) {
      setError('Gagal memuat log aktivitas: ' + err.message);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [actionFilter, debouncedSearch]);

  useEffect(() => {
    if (!isOpen) return;
    fetchLogs(false);
    const interval = setInterval(() => fetchLogs(true), 5000);
    return () => clearInterval(interval);
  }, [isOpen, fetchLogs]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="activity-modal" onClick={(e) => e.stopPropagation()}>
        <div className="activity-header">
          <div>
            <h3 className="modal-title" style={{ margin: 0 }}>Log Aktivitas</h3>
            <p className="activity-subtitle">Siapa yang mengunggah, mengunduh, dan menghapus file (diperbarui otomatis)</p>
          </div>
          <button type="button" className="chat-icon-btn" title="Tutup (Esc)" onClick={onClose}>
            <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" width="18" height="18">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="activity-controls">
          <div className="activity-filters">
            {FILTERS.map(f => (
              <button
                key={f.value}
                type="button"
                className={`activity-filter-btn ${actionFilter === f.value ? 'active' : ''}`}
                onClick={() => setActionFilter(f.value)}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div className="search-box activity-search">
            <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
            <input
              type="text"
              placeholder="Cari nama pengguna, file, folder, atau IP..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        {error && <div className="activity-error">{error}</div>}

        <div className="table-wrapper activity-table-wrapper">
          <table className="files-table activity-table">
            <thead>
              <tr>
                <th>Waktu</th>
                <th>Aksi</th>
                <th>Pengguna</th>
                <th>File / Folder</th>
                <th>Ukuran</th>
              </tr>
            </thead>
            <tbody>
              {loading && logs.length === 0 ? (
                <tr><td colSpan="5"><div className="empty-state"><h4>Memuat log...</h4></div></td></tr>
              ) : logs.length === 0 ? (
                <tr><td colSpan="5"><div className="empty-state"><h4>Belum ada aktivitas</h4><p>Aktivitas upload, download, dan hapus akan muncul di sini.</p></div></td></tr>
              ) : (
                logs.map(log => {
                  const meta = ACTION_META[log.action] || { label: log.action, icon: '•', cls: '' };
                  return (
                    <tr key={log.id}>
                      <td className="file-time-meta" style={{ whiteSpace: 'nowrap' }}>{log.created_at}</td>
                      <td>
                        <span className={`activity-badge ${meta.cls}`}>{meta.icon} {meta.label}</span>
                      </td>
                      <td>
                        <div className="activity-user">
                          <strong>{log.actor_name || '-'}</strong>
                          <small>{log.ip_address || ''}</small>
                        </div>
                      </td>
                      <td>
                        <div className="activity-file">
                          {log.file_name && <span className="activity-file-name" title={log.file_name}>{log.file_name}</span>}
                          <small title={log.folder_path}>{log.folder_path || '-'}</small>
                          {log.details && <small className="activity-details" title={log.details}>{log.details}</small>}
                        </div>
                      </td>
                      <td className="file-size-cell" style={{ whiteSpace: 'nowrap' }}>{formatBytes(log.file_size)}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <div className="activity-footer">Menampilkan {logs.length} aktivitas terbaru</div>
      </div>
    </div>
  );
}
