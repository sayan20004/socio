'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Image as ImageIcon, Search, Trash2, Upload } from 'lucide-react';
import { useWorkspace } from '@/components/workspace-context';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  LoadingBlock,
  Modal,
  PageHeader,
  Select,
} from '@/components/ui/primitives';
import { formatBytes, formatDateInTz } from '@/lib/utils';

interface MediaAssetItem {
  id: string;
  originalName: string;
  mimeType: string;
  mediaType: 'image' | 'video';
  sizeBytes: number;
  folder: string;
  tags: string[];
  altText: string;
  source: 'upload' | 'ai';
  storageProvider: 'local' | 's3';
  url: string;
  createdAt: string;
}

export default function MediaLibraryPage() {
  const { activeWorkspace, system } = useWorkspace();
  const [assets, setAssets] = useState<MediaAssetItem[]>([]);
  const [folders, setFolders] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);

  const [folderFilter, setFolderFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [uploadFolder, setUploadFolder] = useState('general');
  const [uploadTags, setUploadTags] = useState('');

  const [previewAsset, setPreviewAsset] = useState<MediaAssetItem | null>(null);
  const [notice, setNotice] = useState<{ tone: 'success' | 'danger' | 'warning'; text: string } | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);

  const loadAssets = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (folderFilter !== 'all') params.set('folder', folderFilter);
      if (sourceFilter !== 'all') params.set('source', sourceFilter);
      if (query.trim()) params.set('q', query.trim());
      const res = await fetch(`/api/media?${params.toString()}`);
      if (res.ok) {
        const json = await res.json();
        setAssets(json.assets ?? []);
        setFolders(json.folders ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [folderFilter, sourceFilter, query]);

  useEffect(() => {
    if (activeWorkspace?.id) void loadAssets();
  }, [activeWorkspace?.id, loadAssets]);

  const handleUpload = async (file: File) => {
    setUploading(true);
    setNotice(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('folder', uploadFolder.trim() || 'general');
      fd.append('tags', uploadTags);
      const res = await fetch('/api/media', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) {
        setNotice({ tone: 'danger', text: data.error?.message ?? 'Upload failed.' });
        return;
      }
      setNotice({ tone: 'success', text: `Uploaded "${data.asset.originalName}".` });
      void loadAssets();
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (id: string) => {
    setNotice(null);
    const res = await fetch(`/api/media/${id}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok) {
      setNotice({ tone: 'danger', text: data.error?.message ?? 'Delete failed.' });
      return;
    }
    setPreviewAsset(null);
    setNotice({ tone: 'success', text: 'Media asset deleted.' });
    void loadAssets();
  };

  return (
    <div>
      <PageHeader
        title="Media Library"
        description="Workspace-scoped images and videos with signed download URLs and active-job deletion protection."
        actions={
          <>
            <input
              ref={inputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleUpload(f);
                e.target.value = '';
              }}
            />
            <Button loading={uploading} onClick={() => inputRef.current?.click()}>
              <Upload className="h-4 w-4" /> Upload Media
            </Button>
          </>
        }
      />

      {system?.storage.publicUrlRequiredForMeta && (
        <Alert tone="info" className="mb-4">
          Storage mode is <strong>local disk (development)</strong>. For live Meta Graph API media
          ingestion in production, switch to <code>STORAGE_PROVIDER=s3</code> (AWS S3 or Cloudflare R2).
        </Alert>
      )}

      {notice && (
        <Alert tone={notice.tone} className="mb-4">
          {notice.text}
        </Alert>
      )}

      <Card className="p-4 mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              className="pl-8"
              placeholder="Search filename or tag..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <Select value={folderFilter} onChange={(e) => setFolderFilter(e.target.value)} className="w-36">
            <option value="all">All folders</option>
            {folders.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </Select>
          <Select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)} className="w-36">
            <option value="all">All sources</option>
            <option value="upload">Uploads</option>
            <option value="ai">AI Generated</option>
          </Select>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <Input
            className="w-28"
            placeholder="Folder"
            value={uploadFolder}
            onChange={(e) => setUploadFolder(e.target.value)}
            aria-label="Upload folder"
          />
          <Input
            className="w-36"
            placeholder="Tags (comma)"
            value={uploadTags}
            onChange={(e) => setUploadTags(e.target.value)}
            aria-label="Upload tags"
          />
        </div>
      </Card>

      {loading ? (
        <LoadingBlock label="Loading media..." />
      ) : assets.length === 0 ? (
        <EmptyState
          icon={<ImageIcon className="h-5 w-5" />}
          title="No media assets yet"
          description="Upload JPEG, PNG, WebP images (up to 10 MB) or MP4, MOV, WebM videos (up to 100 MB)."
          action={
            <Button size="sm" onClick={() => inputRef.current?.click()}>
              <Upload className="h-3.5 w-3.5" /> Upload first asset
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          {assets.map((asset) => (
            <Card key={asset.id} className="overflow-hidden group">
              <button
                type="button"
                onClick={() => setPreviewAsset(asset)}
                className="block w-full text-left"
              >
                <div className="relative aspect-square bg-slate-100 overflow-hidden">
                  {asset.mediaType === 'image' ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={asset.url}
                      alt={asset.altText || asset.originalName}
                      className="h-full w-full object-cover transition-transform group-hover:scale-105"
                    />
                  ) : (
                    <video src={asset.url} className="h-full w-full object-cover" muted />
                  )}
                  <span className="absolute left-2 top-2">
                    <Badge tone={asset.source === 'ai' ? 'brand' : 'neutral'}>
                      {asset.source === 'ai' ? 'AI' : asset.mediaType}
                    </Badge>
                  </span>
                </div>
                <div className="p-2.5">
                  <p className="truncate text-xs font-medium text-ink">{asset.originalName}</p>
                  <p className="mt-0.5 text-[10px] text-muted">
                    {formatBytes(asset.sizeBytes)} • {asset.folder}
                  </p>
                </div>
              </button>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={Boolean(previewAsset)}
        onClose={() => setPreviewAsset(null)}
        title={previewAsset?.originalName ?? 'Asset preview'}
        maxWidth="max-w-xl"
      >
        {previewAsset && (
          <div className="space-y-4">
            <div className="overflow-hidden rounded-xl border border-line bg-slate-100">
              {previewAsset.mediaType === 'image' ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={previewAsset.url} alt={previewAsset.originalName} className="w-full max-h-96 object-contain" />
              ) : (
                <video src={previewAsset.url} controls className="w-full max-h-96" />
              )}
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs text-muted">
              <p>Type: <strong className="text-ink">{previewAsset.mimeType}</strong></p>
              <p>Size: <strong className="text-ink">{formatBytes(previewAsset.sizeBytes)}</strong></p>
              <p>Folder: <strong className="text-ink">{previewAsset.folder}</strong></p>
              <p>Uploaded: <strong className="text-ink">{formatDateInTz(previewAsset.createdAt, activeWorkspace?.timezone)}</strong></p>
            </div>
            <div className="flex justify-end">
              <Button variant="danger" size="sm" onClick={() => void handleDelete(previewAsset.id)}>
                <Trash2 className="h-3.5 w-3.5" /> Delete Asset
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
