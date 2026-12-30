import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Calendar,
  CloudRain,
  Dices,
  Headphones,
  Info,
  Pause,
  Play,
  Power,
  RefreshCw,
  Sliders,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { ambientSoundscapeEngine } from '../audio/AmbientSoundscapeEngine';
import {
  AMBIENT_CHANNEL_META,
  AMBIENT_PRESETS,
  useAmbientStore,
} from '../stores/useAmbientStore';
import { useUIStore } from '../stores/useUIStore';
import { getEraAccent, resolveCanonicalEra } from '../constants/eras';
import { TrackCover } from './TrackCover';
import type {
  AudioTrack,
  DailyGrailRollRecord,
  DailySongEntry,
  OnThisDayItem,
} from '../types';

interface HomeDailyAndAmbientBentoProps {
  todayLabel: string;
  loadingApi: boolean;
  daily: DailySongEntry | null;
  dailyLocal: AudioTrack | undefined;
  onThisDay: OnThisDayItem[];
  todayGrail: DailyGrailRollRecord | null;
  tracks: AudioTrack[];
  trackById: Map<string, AudioTrack>;
  currentTrackId: string | null;
  isPlaying: boolean;
  findLocalMatch: (juicewrldId?: string, title?: string) => AudioTrack | undefined;
  onPlayOrToggleTrack: (track: AudioTrack, list: AudioTrack[]) => void;
  onPlayTrack: (track: AudioTrack, list: AudioTrack[]) => void;
  onRollDailyGrail: () => void;
}



export const HomeDailyAndAmbientBento: React.FC<HomeDailyAndAmbientBentoProps> = ({
  todayLabel,
  loadingApi,
  daily,
  dailyLocal,
  onThisDay,
  todayGrail,
  tracks,
  trackById,
  currentTrackId,
  isPlaying,
  findLocalMatch,
  onPlayOrToggleTrack,
  onPlayTrack,
  onRollDailyGrail,
}) => {
  const setActiveView = useUIStore((s) => s.setActiveView);
  const openSongInfo = useUIStore((s) => s.openSongInfo);
  const openCatalogSongInfo = useUIStore((s) => s.openCatalogSongInfo);
  const openContextMenu = useUIStore((s) => s.openContextMenu);
  const pushToast = useUIStore((s) => s.pushToast);

  const ambientEnabled = useAmbientStore((s) => s.enabled);
  const ambientMasterVolume = useAmbientStore((s) => s.masterVolume);
  const ambientLoudnessBoost = useAmbientStore((s) => s.loudnessBoost);
  const ambientActivity = useAmbientStore((s) => s.activity);
  const ambientSpace = useAmbientStore((s) => s.space);
  const autoPauseWithMusic = useAmbientStore((s) => s.autoPauseWithMusic);
  const activePresetId = useAmbientStore((s) => s.activePresetId);
  const customPresets = useAmbientStore((s) => s.customPresets);
  const toggleAmbient = useAmbientStore((s) => s.toggleEnabled);
  const setAmbientEnabled = useAmbientStore((s) => s.setEnabled);
  const setAmbientMasterVolume = useAmbientStore((s) => s.setMasterVolume);
  const setAmbientActivity = useAmbientStore((s) => s.setActivity);
  const setAmbientSpace = useAmbientStore((s) => s.setSpace);
  const setPlayWhilePaused = useAmbientStore((s) => s.setPlayWhilePaused);
  const applyAmbientPreset = useAmbientStore((s) => s.applyPreset);
  const setAmbientModalOpen = useAmbientStore((s) => s.setModalOpen);

  const [dailyTab, setDailyTab] = useState<'picks' | 'on-this-day'>('picks');
  const [rmsLevel, setRmsLevel] = useState(0);

  useEffect(() => {
    if (!ambientEnabled) {
      setRmsLevel(0);
      return;
    }
    const id = window.setInterval(() => {
      setRmsLevel(ambientSoundscapeEngine.getMasterRmsLevel());
    }, 85);
    return () => window.clearInterval(id);
  }, [ambientEnabled]);

  const grailTrack = todayGrail ? trackById.get(todayGrail.trackId) : undefined;
  const grailIsPlaying = Boolean(grailTrack && currentTrackId === grailTrack.id && isPlaying);
  const allQuickPresets = [
    ...AMBIENT_PRESETS.map((p) => ({
      id: p.id,
      name: p.name,
      sub: p.tags,
      accent: p.accent,
      isCustom: false,
    })),
    ...customPresets.map((p) => ({
      id: p.id,
      name: p.name,
      sub: 'Custom mix',
      accent: '#f59e0b',
      isCustom: true,
    })),
  ];
  const activePreset = allQuickPresets.find((p) => p.id === activePresetId);
  const playWhilePaused = !autoPauseWithMusic;

  const handleSelectAmbientPreset = (presetId: string) => {
    applyAmbientPreset(presetId);
    if (!ambientEnabled) {
      setAmbientEnabled(true);
    }
  };

  return (
    <section
      aria-label="Daily Vault Discovery & Ambient Soundscape"
      className="grid grid-cols-1 @4xl:grid-cols-12 gap-5 items-stretch"
    >
      {/* Left 8 Cols: Unified Daily Vault Hub (Song of the Day + Daily Grail + On This Day) */}
      <div className="@4xl:col-span-8 vault-glass rounded-[calc(var(--radius-ui)+6px)] border border-white/[0.08] p-5 flex flex-col justify-between gap-4">
        {/* Header with Segmented Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/[0.07]">
          <div>
            <h2 className="text-[15px] font-bold text-white tracking-tight">
              Daily Vault · {todayLabel}
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Curated daily highlight, unheard local Grail Roll, and archive anniversaries.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Daily Vault Views"
            className="flex items-center gap-1 p-1 rounded-xl bg-white/[0.05] border border-white/[0.07] shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={dailyTab === 'picks'}
              onClick={() => setDailyTab('picks')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap ${
                dailyTab === 'picks'
                  ? 'bg-white/[0.14] text-white'
                  : 'text-[var(--text-secondary)] hover:text-white'
              }`}
            >
              Daily Picks
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={dailyTab === 'on-this-day'}
              onClick={() => setDailyTab('on-this-day')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap inline-flex items-center gap-1.5 ${
                dailyTab === 'on-this-day'
                  ? 'bg-white/[0.14] text-white'
                  : 'text-[var(--text-secondary)] hover:text-white'
              }`}
            >
              <span>On This Day</span>
              <span className="font-mono tabular-nums text-[11px] opacity-75">
                {loadingApi && onThisDay.length === 0 ? '…' : onThisDay.length}
              </span>
            </button>
          </div>
        </div>

        {/* Tab Panel Content */}
        {dailyTab === 'picks' ? (
          <div className="grid grid-cols-1 @xl:grid-cols-2 gap-5 flex-1">
            {/* Sub-column 1: Song of the Day */}
            <div
              onContextMenu={(e) => {
                if (!daily) return;
                e.preventDefault();
                if (dailyLocal) {
                  openContextMenu({ track: dailyLocal, x: e.clientX, y: e.clientY });
                } else {
                  openContextMenu({
                    catalogSong: {
                      id: daily.song.id,
                      title: daily.title,
                      era: daily.era,
                      url: daily.song.url,
                      subtitle: daily.song?.dates?.recorded?.text ?? daily.day,
                    },
                    x: e.clientX,
                    y: e.clientY,
                  });
                }
              }}
              className="min-w-0 flex flex-col gap-3 @xl:pr-5 @xl:border-r border-white/[0.07]"
            >
              {(() => {
                const resolvedDailyEra = daily
                  ? resolveCanonicalEra({
                      eraCode: daily.era ?? daily.song?.era,
                      projectName: daily.song?.project,
                      releasedDate: daily.song?.dates?.released?.date ?? daily.song?.dates?.released?.text,
                      recordedDate: daily.song?.dates?.recorded?.date ?? daily.song?.dates?.recorded?.text,
                      title: daily.title,
                    })
                  : null;
                const dailyEraCode = resolvedDailyEra?.eraCode ?? daily?.era;
                const dailyEraColor = dailyEraCode ? getEraAccent(dailyEraCode) : 'var(--accent)';
                return (
                  <>
                    <div className="shrink-0 flex items-center justify-between gap-2 text-xs">
                      <span
                        className="inline-flex items-center gap-1.5 font-semibold"
                        style={{ color: 'var(--accent)' }}
                      >
                        <Sparkles size={13} /> Song of the Day
                      </span>
                      {dailyEraCode && (
                        <span
                          className="text-[11px] font-mono font-semibold"
                          style={{ color: dailyEraColor }}
                        >
                          {dailyEraCode}
                        </span>
                      )}
                    </div>

                    <div className="flex-1 flex items-center py-1">
                      {daily ? (
                        <div className="w-full flex items-center gap-3.5">
                          <div className="w-16 h-16 rounded-xl overflow-hidden shrink-0 border border-white/[0.08] bg-white/[0.04]">
                            <TrackCover
                              src={daily.song?.cover}
                              eraCode={dailyEraCode}
                              title={daily.title}
                              iconSize={22}
                              loading="eager"
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-bold text-white truncate">{daily.title}</div>
                            <div className="text-xs text-[var(--text-secondary)] truncate mt-0.5">
                              {daily.song?.dates?.recorded?.text ?? daily.day}
                            </div>
                            <div className="text-[11px] text-[var(--text-muted)] mt-1">
                              {dailyLocal ? 'Available in your local vault' : 'Archive entry · juicewrld.io'}
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="py-3 text-xs text-[var(--text-muted)] flex items-center gap-2">
                          {loadingApi && <RefreshCw size={13} className="animate-spin" />}
                          <span>
                            {loadingApi
                              ? 'Fetching Song of the Day...'
                              : 'Connect online to sync daily archive highlights.'}
                          </span>
                        </div>
                      )}
                    </div>

                    {daily && (
                      <div className="shrink-0 flex items-center gap-2 pt-2 border-t border-white/[0.06]">
                        <button
                          type="button"
                          onClick={() => {
                            if (dailyLocal) {
                              onPlayOrToggleTrack(dailyLocal, tracks);
                            } else {
                              pushToast(
                                'Not in local vault',
                                'Inspect archive details or scan the folder containing this track.',
                                'info'
                              );
                              openCatalogSongInfo(daily.song.id);
                            }
                          }}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-semibold bg-white text-[#0a0b0e] hover:bg-white/90 transition whitespace-nowrap"
                        >
                          {dailyLocal && currentTrackId === dailyLocal.id && isPlaying ? (
                            <>
                              <Pause size={13} fill="currentColor" /> Pause
                            </>
                          ) : (
                            <>
                              <Play size={13} fill="currentColor" /> {dailyLocal ? 'Play Local' : 'Inspect'}
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            dailyLocal ? openSongInfo(dailyLocal.id) : openCatalogSongInfo(daily.song.id)
                          }
                          className="py-2 px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-xs font-medium text-white transition inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <Info size={13} /> Details
                        </button>
                      </div>
                    )}
                  </>
                );
              })()}
            </div>

            {/* Sub-column 2: Daily Grail Roll */}
            <div className="min-w-0 flex flex-col gap-3 pt-4 @xl:pt-0 border-t @xl:border-t-0 border-white/[0.07]">
              <div className="shrink-0 flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                  <Dices size={14} style={{ color: 'var(--accent)' }} /> Daily Grail Roll
                </span>
                <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)]">
                  {todayGrail?.completedAt ? 'Completed' : '+180 XP'}
                </span>
              </div>

              <div className="flex-1 flex items-center py-1">
                {todayGrail ? (
                  <div className="w-full flex items-center gap-3.5">
                    <div className="w-16 h-16 rounded-xl overflow-hidden shrink-0 border border-white/[0.08] bg-white/[0.04]">
                      <TrackCover
                        track={grailTrack}
                        title={todayGrail.trackTitle}
                        iconSize={22}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-bold text-white truncate">
                        {todayGrail.trackTitle}
                      </div>
                      <div className="text-xs text-[var(--text-secondary)] truncate mt-0.5">
                        {grailTrack
                          ? `${grailTrack.artist}${grailTrack.eraCode ? ` · ${grailTrack.eraCode}` : ''}`
                          : 'Selected from your local library'}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] mt-1">
                        {todayGrail.completedAt
                          ? 'Verified listen logged for today'
                          : 'Listen through 70% to claim +180 XP'}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="w-full py-1 space-y-1">
                    <div className="text-sm font-semibold text-white">
                      Roll an unheard local gem
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                      Draws a fresh track from your least-played files. Complete a verified listen to earn +180 XP and advance Weekly Vault Bingo.
                    </p>
                  </div>
                )}
              </div>

              <div className="shrink-0 flex items-center gap-2 pt-2 border-t border-white/[0.06]">
                {todayGrail ? (
                  <button
                    type="button"
                    disabled={!grailTrack}
                    onClick={() => {
                      if (grailTrack) onPlayTrack(grailTrack, tracks);
                    }}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-semibold text-white transition disabled:opacity-40 whitespace-nowrap"
                    style={{ background: 'var(--accent)', color: 'var(--accent-contrast, #0b0c10)' }}
                  >
                    {grailIsPlaying ? (
                      <>
                        <Pause size={13} fill="currentColor" /> Spinning
                      </>
                    ) : (
                      <>
                        <Play size={13} fill="currentColor" /> Play Grail
                      </>
                    )}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={tracks.length === 0}
                    onClick={onRollDailyGrail}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-semibold transition disabled:opacity-40 whitespace-nowrap"
                    style={{ background: 'var(--accent)', color: 'var(--accent-contrast, #0b0c10)' }}
                  >
                    <Dices size={13} /> Roll Today&apos;s Grail
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setActiveView('games')}
                  className="py-2 px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-xs font-medium text-white transition inline-flex items-center gap-1 whitespace-nowrap"
                >
                  Bingo <ArrowRight size={12} />
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* On This Day Anniversaries Tab */
          <div className="flex-1 flex flex-col justify-between gap-3">
            {loadingApi && onThisDay.length === 0 ? (
              <div className="py-8 text-xs text-[var(--text-muted)] flex items-center gap-2">
                <RefreshCw size={14} className="animate-spin" />
                <span>Scanning exact {todayLabel} anniversaries from juicewrld.io...</span>
              </div>
            ) : onThisDay.length === 0 ? (
              <div className="py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  No studio sessions or official releases match exact date{' '}
                  <span className="text-white font-semibold">{todayLabel}</span> in the archive.
                </div>
                <button
                  type="button"
                  onClick={() => setActiveView('tracker')}
                  className="px-3.5 py-2 rounded-xl bg-white/[0.07] hover:bg-white/[0.13] border border-white/[0.08] text-xs font-medium text-white shrink-0 transition whitespace-nowrap inline-flex items-center gap-1.5"
                >
                  <Calendar size={13} /> Browse Full Tracker
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 @lg:grid-cols-2 gap-2.5 max-h-[210px] overflow-y-auto pr-1">
                {onThisDay.slice(0, 6).map((item) => {
                  const local = findLocalMatch(item.song.id, item.song.title);
                  const isCurrent = Boolean(local && currentTrackId === local.id);
                  const accent = getEraAccent(item.song.era);
                  return (
                    <button
                      key={`${item.song.id}-${item.eventKind}`}
                      type="button"
                      onClick={() => {
                        if (local) onPlayOrToggleTrack(local, tracks);
                        else openCatalogSongInfo(item.song.id);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        if (local) {
                          openContextMenu({ track: local, x: e.clientX, y: e.clientY });
                        } else {
                          openContextMenu({
                            catalogSong: {
                              id: item.song.id,
                              title: item.song.title,
                              era: item.song.era,
                              url: item.song.url,
                              subtitle: `${item.eventKind} ${item.year} · ${item.dateText}`,
                            },
                            x: e.clientX,
                            y: e.clientY,
                          });
                        }
                      }}
                      className={`group flex items-center gap-3 p-2.5 rounded-xl border text-left transition ${
                        isCurrent
                          ? 'bg-white/[0.08] border-[var(--accent)]/60'
                          : 'bg-white/[0.03] border-white/[0.06] hover:bg-white/[0.07] hover:border-white/[0.15]'
                      }`}
                    >
                      <div className="relative w-11 h-11 rounded-lg overflow-hidden bg-white/[0.05] shrink-0">
                        <TrackCover
                          src={item.song.cover}
                          eraCode={item.song.era}
                          title={item.song.title}
                          iconSize={16}
                        />
                        {local && (
                          <div
                            className={`absolute inset-0 bg-black/50 flex items-center justify-center text-white transition ${
                              isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                            }`}
                          >
                            {isCurrent && isPlaying ? (
                              <Pause size={13} fill="currentColor" />
                            ) : (
                              <Play size={13} fill="currentColor" className="ml-0.5" />
                            )}
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-white truncate group-hover:text-[var(--accent)] transition">
                          {item.song.title}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)] truncate mt-0.5 flex items-center gap-1.5">
                          <span className="font-mono tabular-nums">
                            {item.eventKind} {item.year}
                          </span>
                          {item.song.era && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span style={{ color: accent }}>{item.song.era}</span>
                            </>
                          )}
                          {local && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-emerald-400">In Vault</span>
                            </>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {onThisDay.length > 0 && (
              <div className="flex items-center justify-between pt-2 border-t border-white/[0.06] text-[11px] text-[var(--text-muted)]">
                <span className="font-mono tabular-nums">
                  Showing {Math.min(6, onThisDay.length)} of {onThisDay.length} archive matches
                </span>
                <button
                  type="button"
                  onClick={() => setActiveView('tracker')}
                  className="inline-flex items-center gap-1 font-medium text-white/80 hover:text-white transition"
                >
                  Full Tracker <ArrowRight size={12} />
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Right 4 Cols: Inline Ambient Soundscape Quick-Deck */}
      <div className="@4xl:col-span-4 vault-glass rounded-[calc(var(--radius-ui)+6px)] border border-white/[0.08] p-5 flex flex-col justify-between gap-3.5">
        <div className="flex items-center justify-between gap-2.5">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <CloudRain
                size={15}
                style={{ color: ambientEnabled ? 'var(--accent)' : 'var(--text-secondary)' }}
              />
              <h2 className="text-[15px] font-bold text-white tracking-tight truncate">
                Ambient Lab
              </h2>
              {ambientLoudnessBoost && (
                <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/35 text-[9.5px] font-semibold text-amber-200 leading-none">
                  +6 dB
                </span>
              )}
            </div>
            <p className="text-xs text-[var(--text-muted)] mt-0.5 truncate">
              {ambientEnabled
                ? `Active · ${activePreset?.name ?? 'Custom Mix'}`
                : 'Evolving stereo rain, thunder, vinyl & booth air'}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setPlayWhilePaused(!playWhilePaused)}
              aria-pressed={playWhilePaused}
              title={
                playWhilePaused
                  ? 'Play while music is paused: ON (click to auto-pause with music)'
                  : 'Play while music is paused: OFF (click to audition solo)'
              }
              className={`p-1.5 rounded-xl border transition ${
                playWhilePaused
                  ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
                  : 'bg-white/[0.05] border-white/[0.08] text-[var(--text-muted)] hover:text-white hover:bg-white/[0.1]'
              }`}
            >
              <Headphones size={13} />
            </button>

            <button
              type="button"
              onClick={toggleAmbient}
              aria-pressed={ambientEnabled}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 border ${
                ambientEnabled
                  ? 'border-transparent shadow-[0_0_16px_rgba(245,158,11,0.35)]'
                  : 'bg-white/[0.06] hover:bg-white/[0.12] text-white border-white/[0.08]'
              }`}
              style={
                ambientEnabled
                  ? { background: 'var(--accent)', color: 'var(--accent-contrast, #0b0c10)' }
                  : undefined
              }
            >
              <Power size={13} />
              {ambientEnabled ? 'On' : 'Off'}
            </button>
          </div>
        </div>

        {/* Master Bed Level + Live Micro RMS Meter */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
              <Volume2 size={12} /> Master Bed Level
            </span>
            <span className="font-mono tabular-nums text-white font-semibold">
              {Math.round(ambientMasterVolume * 100)}%
            </span>
          </div>
          <div className="flex items-center h-4">
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(ambientMasterVolume * 100)}
              onChange={(e) => setAmbientMasterVolume(Number(e.target.value) / 100)}
              aria-label="Ambient Soundscape Master Volume"
              className="w-full h-1.5 accent-[var(--accent)] cursor-pointer"
            />
          </div>
          <div
            className="h-1.5 w-full rounded-full bg-white/[0.06] overflow-hidden"
            aria-label="Ambient Bus Output Meter"
          >
            <div
              className="h-full rounded-full transition-[width] duration-75"
              style={{
                width: `${ambientEnabled ? Math.min(100, Math.max(4, Math.round(rmsLevel * 100))) : 0}%`,
                background:
                  rmsLevel > 0.82
                    ? 'linear-gradient(90deg, #f59e0b 0%, #fb7185 100%)'
                    : 'linear-gradient(90deg, #34d399 0%, #f59e0b 100%)',
              }}
            />
          </div>
        </div>

        {/* Compact Macro Controls: Activity + Space */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[10.5px]">
              <span className="inline-flex items-center gap-1 text-[var(--text-secondary)]">
                <Activity size={11} /> Activity
              </span>
              <span className="font-mono tabular-nums text-white/85">
                {Math.round(ambientActivity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(ambientActivity * 100)}
              onChange={(e) => setAmbientActivity(Number(e.target.value) / 100)}
              aria-label="Ambient Activity"
              className="w-full h-1 accent-[var(--accent)] cursor-pointer"
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[10.5px]">
              <span className="inline-flex items-center gap-1 text-[var(--text-secondary)]">
                <Sparkles size={11} /> Space
              </span>
              <span className="font-mono tabular-nums text-white/85">
                {Math.round(ambientSpace * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(ambientSpace * 100)}
              onChange={(e) => setAmbientSpace(Number(e.target.value) / 100)}
              aria-label="Ambient Stereo Space"
              className="w-full h-1 accent-[var(--accent)] cursor-pointer"
            />
          </div>
        </div>

        {/* Scrollable 2-Column Presets Grid (Curated + Custom) */}
        <div className="grid grid-cols-2 gap-1.5 max-h-[164px] overflow-y-auto pr-0.5">
          {allQuickPresets.map((preset) => {
            const isSelected = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleSelectAmbientPreset(preset.id)}
                className={`px-2.5 py-2 rounded-xl border text-left transition duration-150 ${
                  isSelected && ambientEnabled
                    ? 'bg-white/[0.11] border-[var(--accent)]/60 text-white'
                    : isSelected
                      ? 'bg-white/[0.06] border-white/[0.14] text-white'
                      : 'bg-white/[0.025] border-white/[0.06] text-[var(--text-secondary)] hover:bg-white/[0.06] hover:text-white'
                }`}
              >
                <div className="text-[11.5px] font-semibold truncate">{preset.name}</div>
                <div className="text-[10px] text-[var(--text-muted)] truncate mt-0.5">
                  {isSelected && ambientEnabled ? 'Playing now' : preset.sub}
                </div>
              </button>
            );
          })}
        </div>

        {/* Full Mixer Launch */}
        <button
          type="button"
          onClick={() => setAmbientModalOpen(true)}
          className="w-full py-2 px-3 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-xs font-medium text-white transition inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
        >
          <Sliders size={13} /> Open {AMBIENT_CHANNEL_META.length}-Channel Mixer
        </button>
      </div>
    </section>
  );
};
