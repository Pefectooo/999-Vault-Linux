export function getLocalDateKey(ts: number | Date = Date.now()): string {
  const d = ts instanceof Date ? ts : new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function computeListeningStreaks(
  dailyActivity: Record<string, { seconds: number; plays: number }>,
  now = new Date()
): { currentStreak: number; longestStreak: number } {
  const activeKeys = new Set<string>();
  for (const [key, val] of Object.entries(dailyActivity)) {
    if ((val.seconds ?? 0) >= 30 || (val.plays ?? 0) >= 1) {
      activeKeys.add(key);
    }
  }
  if (activeKeys.size === 0) return { currentStreak: 0, longestStreak: 0 };

  // Compute current streak ending today or yesterday
  let currentStreak = 0;
  const cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (!activeKeys.has(getLocalDateKey(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (activeKeys.has(getLocalDateKey(cursor))) {
    currentStreak++;
    cursor.setDate(cursor.getDate() - 1);
  }

  // Compute all-time longest consecutive day run
  const sortedDates = Array.from(activeKeys)
    .map((k) => {
      const [y, m, d] = k.split('-').map((n) => parseInt(n, 10));
      return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1).getTime();
    })
    .sort((a, b) => a - b);

  let longestStreak = 1;
  let run = 1;
  for (let i = 1; i < sortedDates.length; i++) {
    const diffDays = Math.round((sortedDates[i]! - sortedDates[i - 1]!) / (24 * 60 * 60 * 1000));
    if (diffDays === 1) {
      run++;
      if (run > longestStreak) longestStreak = run;
    } else if (diffDays > 1) {
      run = 1;
    }
  }

  return { currentStreak, longestStreak: Math.max(longestStreak, currentStreak) };
}
