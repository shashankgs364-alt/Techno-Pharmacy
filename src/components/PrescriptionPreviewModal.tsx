import React, { useEffect, useState } from 'react';
import { FileText, Loader2, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

interface PrescriptionPreviewModalProps {
  url: string | null;
  onClose: () => void;
}

export const PrescriptionPreviewModal: React.FC<PrescriptionPreviewModalProps> = ({
  url,
  onClose,
}) => {
  const { getIdToken } = useAuth();
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [mimeType, setMimeType] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!url) {
      setObjectUrl(null);
      setMimeType('');
      setError(null);
      setLoading(false);
      return;
    }

    if (url.startsWith('data:image/')) {
      setObjectUrl(url);
      setMimeType('image/jpeg');
      setError(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    let createdUrl: string | null = null;

    async function loadPrescription() {
      setLoading(true);
      setError(null);
      try {
        const token = await getIdToken();
        const res = await fetch(url!, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const contentType = (res.headers.get('content-type') || '').toLowerCase();
        const resolvedUrl = res.url || url!;
        if (!res.ok) {
          if (contentType.includes('json')) {
            const data = (await res.json().catch(() => ({}))) as { error?: string };
            throw new Error(data.error || `Request to ${resolvedUrl} failed (HTTP ${res.status}).`);
          }
          throw new Error(
            `Request to ${resolvedUrl} failed (HTTP ${res.status}): ${contentType || 'unexpected response'}.`
          );
        }
        if (contentType.includes('text/html')) {
          throw new Error(
            `Request to ${resolvedUrl} returned HTML (HTTP ${res.status}) instead of a prescription file.`
          );
        }
        const blob = await res.blob();
        if (cancelled) return;
        createdUrl = URL.createObjectURL(blob);
        setMimeType(blob.type);
        setObjectUrl(createdUrl);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load prescription');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadPrescription();

    return () => {
      cancelled = true;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [url, getIdToken]);

  if (!url) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <FileText className="w-4 h-4 text-emerald-600" />
            <span>Prescription Document</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100"
            aria-label="Close prescription preview"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 flex-1 overflow-auto bg-slate-50 flex items-center justify-center min-h-[320px]">
          {loading ? (
            <div className="flex flex-col items-center gap-2 text-sm text-slate-600">
              <Loader2 className="w-6 h-6 animate-spin text-emerald-600" />
              <span>Loading prescription...</span>
            </div>
          ) : error ? (
            <div className="text-center text-sm text-red-600 p-4">{error}</div>
          ) : objectUrl && mimeType === 'application/pdf' ? (
            <iframe
              src={objectUrl}
              title="Prescription PDF"
              className="w-full h-[65vh] rounded-xl border border-slate-200 bg-white"
            />
          ) : objectUrl ? (
            <img
              src={objectUrl}
              alt="Customer uploaded prescription"
              className="max-w-full max-h-[70vh] rounded-xl object-contain border border-slate-200 bg-white"
            />
          ) : null}
        </div>
      </div>
    </div>
  );
};
