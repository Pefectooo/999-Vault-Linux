import React, { useRef, useState } from 'react';
import { Upload, Loader2 } from 'lucide-react';
import { vaultApi } from '../utils/vaultBridge';
import { useLibraryStore } from '../stores/useLibraryStore';
import { useUIStore } from '../stores/useUIStore';
import type { AudioTrack } from '../types';

interface CoverDropZoneProps {
  track: AudioTrack | null | undefined;
  children: React.ReactNode;
  className?: string;
  onApplied?: () => void;
}

const VALID_IMAGE_EXT = /\.(png|jpe?g|webp|gif)$/i;

export const CoverDropZone: React.FC<CoverDropZoneProps> = ({
  track,
  children,
  className = '',
  onApplied,
}) => {
  const setTrackCover = useLibraryStore((s) => s.setTrackCover);
  const pushToast = useUIStore((s) => s.pushToast);

  const dragDepthRef = useRef(0);
  const [dragging, setDragging] = useState(false);
  const [saving, setSaving] = useState(false);

  const hasFiles = (e: React.DragEvent): boolean => {
    const types = Array.from(e.dataTransfer?.types ?? []);
    return types.includes('Files');
  };

  const handleDragEnter = (e: React.DragEvent) => {
    if (!track || !hasFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    setDragging(true);
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (!track || !hasFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (!track) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setDragging(false);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    dragDepthRef.current = 0;
    setDragging(false);
    if (!track || !hasFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();

    const files = Array.from(e.dataTransfer.files ?? []);
    const imageFile = files.find(
      (f) => f.type.startsWith('image/') || VALID_IMAGE_EXT.test(f.name)
    );
    if (!imageFile) {
      pushToast('Unsupported File', 'Drop a PNG, JPG, WebP, or GIF image.', 'warning');
      return;
    }

    setSaving(true);
    try {
      const buf = await imageFile.arrayBuffer();
      const saved = await vaultApi.dialogs.saveDroppedCoverImage({
        bytes: new Uint8Array(buf),
        mimeType: imageFile.type || undefined,
        fileName: imageFile.name,
      });
      if (!saved) {
        pushToast('Cover Save Failed', 'Could not save dropped image (max 15 MB).', 'error');
        return;
      }
      await setTrackCover(track.id, {
        id: `local-${saved.cacheKey}`,
        url: saved.mediaUrl,
        cacheKey: saved.cacheKey,
        credit: `Dropped image (${imageFile.name})`,
        source: 'local',
      });
      pushToast('Cover Art Updated', `${track.title} · Adaptive palette synced`, 'success');
      onApplied?.();
    } catch (err) {
      pushToast('Cover Drop Failed', err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={(e) => void handleDrop(e)}
      className={`relative ${className}`}
    >
      {children}
      {(dragging || saving) && track && (
        <div className="pointer-events-none absolute inset-0 z-20 rounded-2xl border-2 border-dashed border-[var(--accent)] bg-black/75 backdrop-blur-sm flex flex-col items-center justify-center gap-2 text-center px-4">
          {saving ? (
            <>
              <Loader2 size={22} className="animate-spin text-[var(--accent)]" />
              <span className="text-xs font-semibold text-white">Saving cover art...</span>
            </>
          ) : (
            <>
              <Upload size={22} style={{ color: 'var(--accent)' }} />
              <span className="text-xs font-semibold text-white">Drop image to set cover</span>
              <span className="text-[10.5px] text-white/65">PNG, JPG, WebP or GIF</span>
            </>
          )}
        </div>
      )}
    </div>
  );
};
