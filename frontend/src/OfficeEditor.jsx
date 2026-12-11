import React, { useEffect, useRef, useState } from 'react';

// Extensions the ONLYOFFICE editor can open; the server decides edit vs. view per format.
export const OFFICE_EXTENSIONS = new Set([
  'xlsx', 'xls', 'xlsm', 'xltx', 'ods', 'csv',
  'docx', 'doc', 'docm', 'dotx', 'odt', 'rtf', 'txt',
  'pptx', 'ppt', 'pptm', 'potx', 'odp',
  'pdf',
]);

const scriptPromises = {};

function loadDocsApi(docServerUrl) {
  const src = `${docServerUrl}/web-apps/apps/api/documents/api.js`;
  if (!scriptPromises[src]) {
    scriptPromises[src] = new Promise((resolve, reject) => {
      const el = document.createElement('script');
      el.src = src;
      el.async = true;
      el.onload = () => (window.DocsAPI ? resolve(window.DocsAPI) : reject(new Error('DocsAPI tidak tersedia')));
      el.onerror = () => {
        delete scriptPromises[src];
        el.remove();
        reject(new Error(`Document Server tidak bisa dihubungi (${docServerUrl}).`));
      };
      document.head.appendChild(el);
    });
  }
  return scriptPromises[src];
}

/**
 * Full-screen ONLYOFFICE editor. Everyone who opens the same file at the same time edits it together live.
 * props: file { name }, targetPath, userName, onClose(changed)
 */
export default function OfficeEditor({ file, targetPath, userName, onClose }) {
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [canEdit, setCanEdit] = useState(false);
  const editorRef = useRef(null);
  const placeholderId = useRef(`oo-editor-${Math.random().toString(36).slice(2)}`);

  useEffect(() => {
    if (!file) return undefined;
    let cancelled = false;

    (async () => {
      try {
        const params = new URLSearchParams({ target_path: targetPath, filename: file.name, user: userName || '' });
        const res = await fetch(`/api/office/config?${params}`);
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.message || `Gagal membuka editor (HTTP ${res.status}).`);

        const docServerUrl = data.doc_server_url || `${window.location.protocol}//${window.location.hostname}:8081`;
        const DocsAPI = await loadDocsApi(docServerUrl);
        if (cancelled) return;

        setCanEdit(!!data.can_edit);
        editorRef.current = new DocsAPI.DocEditor(placeholderId.current, {
          ...data.config,
          events: {
            onAppReady: () => setLoading(false),
            onError: (e) => setError(e?.data?.errorDescription || 'Terjadi kesalahan di editor.'),
          },
        });
      } catch (e) {
        if (!cancelled) {
          setError(e.message || String(e));
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      try { editorRef.current?.destroyEditor(); } catch { /* already gone */ }
      editorRef.current = null;
    };
  }, [file, targetPath, userName]);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && error) onClose(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [error, onClose]);

  if (!file) return null;

  return (
    <div className="office-overlay">
      <div className="office-header">
        <div className="office-title">
          <span className="office-badge">{canEdit ? 'Edit bersama' : 'Lihat'}</span>
          <span className="office-filename" title={file.name}>{file.name}</span>
        </div>
        <div className="office-hint">
          {canEdit && 'Perubahan tersimpan otomatis setelah semua editor ditutup. Ctrl+S untuk simpan langsung.'}
        </div>
        <button type="button" className="office-close" onClick={() => onClose(canEdit)} title="Tutup editor">
          ✕ Tutup
        </button>
      </div>
      <div className="office-body">
        {loading && !error && <div className="office-status">Membuka editor…</div>}
        {error && (
          <div className="office-status office-error">
            <strong>Editor online tidak bisa dibuka</strong>
            <span>{error}</span>
          </div>
        )}
        <div id={placeholderId.current} className="office-frame" />
      </div>
    </div>
  );
}
