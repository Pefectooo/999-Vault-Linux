import React, { useEffect, useRef, useState } from 'react';
import { Play, Pause, ExternalLink, Volume2, Video, Music2 } from 'lucide-react';
import { usePlayerStore } from '../stores/usePlayerStore';
import { vaultApi } from '../utils/vaultBridge';
import { formatDuration } from '../utils/format';
import type { TrackSnippet } from '../types';

interface SnippetPlayerProps {
  snippet: TrackSnippet;
}

function isDirectAudioUrl(url: string): boolean {
  return (
    url.startsWith('vault-audio://') ||
    url.startsWith('vault-media://audio/') ||
    /\.(mp3|wav|flac|m4a|ogg|aac|opus)(\?|$)/i.test(url)
  );
}

export const SnippetPlayer: React.FC<SnippetPlayerProps> = ({ snippet }) => {
  const pauseForSnippet = usePlayerStore((s) => s.pauseForSnippet);
  const resumeAfterSnippet = usePlayerStore((s) => s.resumeAfterSnippet);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [embedOpen, setEmbedOpen] = useState(false);
  const [resolvedSrc, setResolvedSrc] = useState<string | null>(
    isDirectAudioUrl(snippet.url) ? snippet.url : null
  );

  useEffect(() => {
    let active = true;
    if (snippet.localPath && !isDirectAudioUrl(snippet.url)) {
      void vaultApi.library.allowExtraAudio(snippet.localPath).then((url) => {
        if (active) setResolvedSrc(url);
      });
    } else if (isDirectAudioUrl(snippet.url)) {
      setResolvedSrc(snippet.url);
    }
    return () => {
      active = false;
    };
  }, [snippet.localPath, snippet.url]);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.removeAttribute('src');
        audioRef.current.load();
      }
      if (playing || embedOpen) {
        resumeAfterSnippet();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleAudioPlay = async () => {
    const el = audioRef.current;
    if (!el || !resolvedSrc) return;
    if (playing) {
      el.pause();
      setPlaying(false);
      resumeAfterSnippet();
    } else {
      pauseForSnippet();
      await el.play().catch(() => {
        resumeAfterSnippet();
      });
      setPlaying(true);
    }
  };

  const toggleEmbedPreview = () => {
    if (embedOpen) {
      setEmbedOpen(false);
      resumeAfterSnippet();
    } else {
      pauseForSnippet();
      setEmbedOpen(true);
    }
  };

  const pct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div className="p-4 rounded-2xl bg-white/[0.04] border border-[var(--border-subtle)] space-y-3">
      <div className="flex items-start gap-3.5">
        {snippet.poster ? (
          <img
            src={snippet.poster}
            alt=""
            className="w-14 h-14 rounded-xl object-cover shrink-0 border border-white/10"
          />
        ) : (
          <div className="w-14 h-14 rounded-xl bg-white/[0.06] flex items-center justify-center shrink-0 text-[var(--accent)]">
            {snippet.kind === 'audio' ? <Music2 size={22} /> : <Video size={22} />}
          </div>
        )}

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-[var(--text-primary)] truncate">
              {snippet.title}
            </h4>
            <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded-full bg-white/[0.07] text-[var(--text-secondary)] shrink-0">
              {snippet.category}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 mt-1">
            {snippet.tagLabels.map((lbl) => (
              <span key={lbl} className="text-[10px] px-1.5 py-0.5 rounded bg-white/[0.05] text-[var(--text-muted)]">
                {lbl}
              </span>
            ))}
            {snippet.dateText && (
              <span className="text-[10.5px] font-mono text-[var(--text-muted)]">· {snippet.dateText}</span>
            )}
          </div>
        </div>
      </div>

      {resolvedSrc ? (
        <div className="flex items-center gap-3 pt-1">
          <audio
            ref={audioRef}
            src={resolvedSrc}
            preload="metadata"
            onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
            onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
            onEnded={() => {
              setPlaying(false);
              setCurrentTime(0);
              resumeAfterSnippet();
            }}
          />
          <button
            type="button"
            onClick={() => void toggleAudioPlay()}
            className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition hover:scale-105"
            style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
            aria-label={playing ? 'Pause snippet' : 'Play snippet'}
          >
            {playing ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" className="ml-0.5" />}
          </button>

          <div
            className="flex-1 h-2 rounded-full bg-white/[0.1] cursor-pointer overflow-hidden"
            onClick={(e) => {
              const el = audioRef.current;
              if (!el || duration <= 0) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
              el.currentTime = ratio * duration;
              setCurrentTime(el.currentTime);
            }}
          >
            <div className="h-full rounded-full transition-all duration-100" style={{ width: `${pct}%`, background: 'var(--accent)' }} />
          </div>

          <span className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
            {formatDuration(currentTime)} / {formatDuration(duration)}
          </span>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={toggleEmbedPreview}
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition"
            style={
              embedOpen
                ? { background: 'rgba(244,63,94,0.2)', color: '#fda4af' }
                : { background: 'var(--accent)', color: 'var(--accent-contrast)' }
            }
          >
            {embedOpen ? <Pause size={13} /> : <Volume2 size={13} />}
            <span>{embedOpen ? 'Close Snippet & Resume Track' : 'Preview Inline (Pauses Main Playback)'}</span>
          </button>

          <button
            type="button"
            onClick={() => void vaultApi.shell.openExternal(snippet.url)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs text-[var(--text-secondary)] hover:text-white transition"
          >
            <ExternalLink size={12} />
            <span>Open on juicewrld.io</span>
          </button>
        </div>
      )}

      {embedOpen && !resolvedSrc && (
        <div className="mt-2 rounded-xl overflow-hidden border border-white/10 bg-black/60">
          {vaultApi.isElectron ? (
            <webview
              src={snippet.url}
              className="w-full h-[360px]"
              title={snippet.title}
            />
          ) : (
            <iframe
              src={snippet.url}
              title={snippet.title}
              sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
              className="w-full h-[320px] border-0"
            />
          )}
        </div>
      )}
    </div>
  );
};
