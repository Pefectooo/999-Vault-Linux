import React, { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Compass,
  Disc3,
  Film,
  Play,
  RefreshCw,
  Share2,
  Sparkles,
  Trophy,
  XCircle,
} from 'lucide-react';
import { getEraAccent } from '../../constants/eras';
import type {
  AudioTrack,
  EraYearResult,
  GameModeId,
  GamePlayStyle,
  TrackStatus,
} from '../../types';

export interface RevealSongSummary {
  id: string;
  catalogId: string | null;
  localTrackId: string | null;
  title: string;
  altTitles: string[];
  eraCode: string | null;
  eraName: string | null;
  status: TrackStatus;
  recordedDateText: string | null;
  previewedDateText: string | null;
  producers: string[];
  coverUrl: string | null;
  snippetTitle?: string | null;
}

interface GameRevealCardProps {
  mode: GameModeId;
  playStyle: GamePlayStyle;
  won: boolean;
  attemptsUsed: number;
  maxAttempts: number;
  eraYearResult?: EraYearResult | null;
  song: RevealSongSummary;
  localTrack: AudioTrack | null;
  shareText: string;
  onShare: () => void;
  onPlayLocalSong?: (track: AudioTrack) => void;
  onOpenInTracker: () => void;
  onOpenInSnippetsVault?: () => void;
  onNextRound?: () => void;
  onSwitchToEndless?: () => void;
}

export const GameRevealCard: React.FC<GameRevealCardProps> = ({
  mode,
  playStyle,
  won,
  attemptsUsed,
  maxAttempts,
  eraYearResult,
  song,
  localTrack,
  shareText,
  onShare,
  onPlayLocalSong,
  onOpenInTracker,
  onOpenInSnippetsVault,
  onNextRound,
  onSwitchToEndless,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const [copied, setCopied] = useState(false);

  const eraAccent = getEraAccent(song.eraCode);
  const isGrail = mode === 'unsurfaced' || song.status === 'unsurfaced';
  const dateDisplay = song.recordedDateText
    ? `Recorded ${song.recordedDateText}`
    : song.previewedDateText
      ? `Previewed ${song.previewedDateText}`
      : null;

  const handleCopyShare = () => {
    onShare();
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  let headline = won
    ? `Solved in ${attemptsUsed} ${attemptsUsed === 1 ? 'attempt' : 'attempts'}`
    : `Out of attempts (${maxAttempts}/${maxAttempts})`;
  let accentOutcome = won ? '#10b981' : '#f43f5e';

  if (mode === 'era-year' && eraYearResult) {
    if (eraYearResult.tier === 'perfect') {
      headline = 'Perfect Match · +100 pts';
      accentOutcome = '#10b981';
    } else if (eraYearResult.tier === 'era-only') {
      headline = 'Exact Era Only · +50 pts';
      accentOutcome = '#f59e0b';
    } else if (eraYearResult.tier === 'year-only') {
      headline = 'Exact Year Only · +50 pts';
      accentOutcome = '#f59e0b';
    } else {
      headline = 'Missed Era & Year · 0 pts';
      accentOutcome = '#f43f5e';
    }
  }

  return (
    <div className="vault-glass rounded-2xl border border-white/[0.1] p-6 space-y-5 animate-pop-in">
      {/* Outcome Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/[0.08]">
        <div className="flex items-center gap-2.5">
          {won || eraYearResult?.tier === 'perfect' ? (
            <CheckCircle2 size={20} style={{ color: accentOutcome }} />
          ) : eraYearResult && eraYearResult.points > 0 ? (
            <Trophy size={20} style={{ color: accentOutcome }} />
          ) : (
            <XCircle size={20} style={{ color: accentOutcome }} />
          )}
          <div>
            <div className="text-base font-bold text-white">{headline}</div>
            <div className="text-xs text-[var(--text-muted)]">
              {playStyle === 'daily' ? 'Daily Challenge completed — comeback tomorrow for a new puzzle' : 'Endless Practice round complete'}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={handleCopyShare}
          title={shareText}
          className="px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition border border-white/[0.12] bg-white/[0.07] hover:bg-white/[0.13] text-white"
        >
          {copied ? <Check size={14} className="text-emerald-400" /> : <Share2 size={14} />}
          <span>{copied ? 'Copied Result' : 'Share Result'}</span>
        </button>
      </div>

      {/* Track Identity */}
      <div className="flex flex-col sm:flex-row items-start gap-5">
        <div className="relative w-28 h-28 rounded-xl overflow-hidden shrink-0 border border-white/[0.1] bg-black/40">
          {song.coverUrl && !imgFailed ? (
            <img
              src={song.coverUrl}
              alt={`${song.title} cover art`}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div
              className="w-full h-full flex flex-col items-center justify-center gap-1.5"
              style={{
                background: isGrail
                  ? 'linear-gradient(135deg, rgba(245,158,11,0.28) 0%, rgba(15,17,26,0.95) 100%)'
                  : `linear-gradient(135deg, ${eraAccent}36 0%, rgba(15,17,26,0.95) 100%)`,
              }}
            >
              {isGrail ? (
                <Sparkles size={26} className="text-amber-300" />
              ) : (
                <Disc3 size={28} style={{ color: eraAccent }} />
              )}
              <span className="text-[10px] font-mono text-white/70">
                {isGrail ? 'GRAIL' : song.eraCode ?? '999'}
              </span>
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-2">
          <div>
            <h3 className="text-xl font-bold tracking-tight text-white leading-snug">
              {song.title}
            </h3>
            {song.altTitles.length > 0 && (
              <p className="text-xs text-[var(--text-secondary)] mt-1">
                AKA: {song.altTitles.join(' · ')}
              </p>
            )}
          </div>

          {/* Unboxed clean metadata line */}
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--text-secondary)]">
            {song.eraCode && (
              <span className="font-mono font-semibold" style={{ color: eraAccent }}>
                {song.eraCode}
                {song.eraName && song.eraName !== song.eraCode ? ` (${song.eraName})` : ''}
              </span>
            )}
            {song.eraCode && dateDisplay && <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>}
            {dateDisplay && <span className="tabular-nums">{dateDisplay}</span>}
            {song.producers.length > 0 && (
              <>
                <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                <span>Prod. {song.producers.join(', ')}</span>
              </>
            )}
          </div>

          {mode === 'era-year' && eraYearResult && (
            <div className="flex flex-wrap items-center gap-4 pt-1 text-xs font-mono tabular-nums">
              <span className={eraYearResult.pickedEra === eraYearResult.targetEra ? 'text-emerald-400' : 'text-rose-400'}>
                Your Era: {eraYearResult.pickedEra} → {eraYearResult.targetEra}
              </span>
              <span className={eraYearResult.pickedYear === eraYearResult.targetYear ? 'text-emerald-400' : 'text-rose-400'}>
                Your Year: {eraYearResult.pickedYear} → {eraYearResult.targetYear}
              </span>
            </div>
          )}

          {mode === 'unsurfaced' && song.snippetTitle && (
            <div className="text-xs text-[var(--text-muted)]">
              Snippet played: <span className="text-[var(--text-secondary)]">{song.snippetTitle}</span>
            </div>
          )}
        </div>
      </div>

      {/* Context-Aware Vault Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-white/[0.08]">
        <div className="flex flex-wrap items-center gap-2">
          {mode !== 'unsurfaced' && localTrack && onPlayLocalSong && (
            <button
              type="button"
              onClick={() => onPlayLocalSong(localTrack)}
              className="px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition hover:brightness-110"
              style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
            >
              <Play size={13} fill="currentColor" />
              <span>Play Full Song in Vault</span>
            </button>
          )}

          {mode === 'unsurfaced' && onOpenInSnippetsVault && (
            <button
              type="button"
              onClick={onOpenInSnippetsVault}
              className="px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition bg-amber-400 text-[#0a0b0e] hover:bg-amber-300"
            >
              <Film size={13} />
              <span>Open in Snippets Vault</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenInTracker}
            className="px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition bg-white/[0.07] hover:bg-white/[0.14] border border-white/[0.1] text-white"
          >
            <Compass size={13} />
            <span>{mode === 'unsurfaced' ? 'Inspect in Tracker' : 'Open in Tracker'}</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          {playStyle === 'endless' && onNextRound && (
            <button
              type="button"
              onClick={onNextRound}
              className="px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition bg-white text-[#0a0b0e] hover:bg-white/90"
            >
              <RefreshCw size={13} />
              <span>Next Round</span>
            </button>
          )}

          {playStyle === 'daily' && onSwitchToEndless && (
            <button
              type="button"
              onClick={onSwitchToEndless}
              className="px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition bg-white/[0.08] hover:bg-white/[0.15] text-white"
            >
              <RefreshCw size={13} />
              <span>Play Endless Practice</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
