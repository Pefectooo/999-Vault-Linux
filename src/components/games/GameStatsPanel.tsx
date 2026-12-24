import React, { useState } from 'react';
import { BarChart3, Flame, Trophy, X } from 'lucide-react';
import { useGamesStore } from '../../stores/useGamesStore';
import type { GameModeId } from '../../types';

interface GameStatsModalProps {
  open: boolean;
  initialMode: GameModeId;
  onClose: () => void;
}

const MODE_TABS: Array<{ id: GameModeId; label: string }> = [
  { id: 'audio', label: 'Audio Guess' },
  { id: 'lyrics', label: 'Lyric Guess' },
  { id: 'era-year', label: 'Era & Year' },
  { id: 'unsurfaced', label: 'Unsurfaced Grails' },
];

export const GameStatsModal: React.FC<GameStatsModalProps> = ({
  open,
  initialMode,
  onClose,
}) => {
  const statsByMode = useGamesStore((s) => s.stats);
  const [selectedMode, setSelectedMode] = useState<GameModeId>(initialMode);

  React.useEffect(() => {
    if (open) setSelectedMode(initialMode);
  }, [open, initialMode]);

  if (!open) return null;

  const st = statsByMode[selectedMode];
  const winPct = st.gamesPlayed > 0 ? Math.round((st.gamesWon / st.gamesPlayed) * 100) : 0;
  const maxBar = Math.max(1, ...st.distribution);

  const distLabels =
    selectedMode === 'era-year'
      ? ['Perfect (100)', 'Era Only (50)', 'Year Only (50)', 'Miss (0)']
      : ['Attempt 1', 'Attempt 2', 'Attempt 3', 'Attempt 4', 'Attempt 5', 'Missed'];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-md"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-[#10121a]/95 border border-white/[0.12] shadow-2xl p-6 space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <BarChart3 size={18} style={{ color: 'var(--accent)' }} />
            <h2 className="text-lg font-bold text-white">999 Vaultle Statistics</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-white hover:bg-white/[0.08] transition"
            aria-label="Close statistics"
          >
            <X size={16} />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-xl bg-white/[0.04] border border-white/[0.07]">
          {MODE_TABS.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setSelectedMode(m.id)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition ${
                selectedMode === m.id
                  ? 'bg-white/[0.14] text-white'
                  : 'text-[var(--text-secondary)] hover:text-white'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        {/* KPI Grid */}
        <div className="grid grid-cols-4 gap-3 text-center">
          <div className="p-3 rounded-xl bg-white/[0.04] border border-white/[0.07]">
            <div className="text-xl font-bold font-mono tabular-nums text-white">{st.gamesPlayed}</div>
            <div className="text-[11px] text-[var(--text-muted)] mt-0.5">Played</div>
          </div>
          <div className="p-3 rounded-xl bg-white/[0.04] border border-white/[0.07]">
            <div className="text-xl font-bold font-mono tabular-nums text-white">{winPct}%</div>
            <div className="text-[11px] text-[var(--text-muted)] mt-0.5">Win Rate</div>
          </div>
          <div className="p-3 rounded-xl bg-white/[0.04] border border-white/[0.07]">
            <div className="text-xl font-bold font-mono tabular-nums text-amber-300 flex items-center justify-center gap-1">
              <Flame size={15} />
              <span>{st.currentStreak}</span>
            </div>
            <div className="text-[11px] text-[var(--text-muted)] mt-0.5">Daily Streak</div>
          </div>
          <div className="p-3 rounded-xl bg-white/[0.04] border border-white/[0.07]">
            <div className="text-xl font-bold font-mono tabular-nums text-white flex items-center justify-center gap-1">
              <Trophy size={14} style={{ color: 'var(--accent)' }} />
              <span>{selectedMode === 'era-year' ? st.totalPoints : st.bestStreak}</span>
            </div>
            <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
              {selectedMode === 'era-year' ? 'Total Pts' : 'Best Streak'}
            </div>
          </div>
        </div>

        {/* Distribution */}
        <div className="space-y-2.5">
          <div className="text-xs font-semibold text-[var(--text-secondary)]">
            {selectedMode === 'era-year' ? 'Accuracy Breakdown' : 'Guess Distribution'}
          </div>
          <div className="space-y-2">
            {distLabels.map((label, idx) => {
              const count = st.distribution[idx] ?? 0;
              const widthPct = count > 0 ? Math.max(8, Math.round((count / maxBar) * 100)) : 0;
              const isMiss = idx === distLabels.length - 1;
              return (
                <div key={label} className="flex items-center gap-3 text-xs">
                  <span className="w-28 shrink-0 text-[var(--text-secondary)] font-mono text-[11px]">
                    {label}
                  </span>
                  <div className="flex-1 h-5 rounded-md bg-white/[0.05] overflow-hidden flex items-center">
                    {count > 0 && (
                      <div
                        className="h-full rounded-md flex items-center justify-end px-2 text-[11px] font-mono tabular-nums font-bold"
                        style={{
                          width: `${widthPct}%`,
                          background: isMiss ? 'rgba(244,63,94,0.45)' : 'var(--accent)',
                          color: isMiss ? '#fecdd3' : 'var(--accent-contrast)',
                        }}
                      >
                        {count}
                      </div>
                    )}
                  </div>
                  {count === 0 && (
                    <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)]">0</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
