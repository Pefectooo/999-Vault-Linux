export function moveQueueItemInArray(
  queueIds: string[],
  queueIndex: number,
  from: number,
  to: number
): { queueIds: string[]; queueIndex: number } {
  if (
    from === to ||
    from < 0 ||
    from >= queueIds.length ||
    to < 0 ||
    to >= queueIds.length
  ) {
    return { queueIds, queueIndex };
  }
  const next = [...queueIds];
  const [moved] = next.splice(from, 1);
  if (!moved) return { queueIds, queueIndex };
  next.splice(to, 0, moved);

  let nextIdx = queueIndex;
  if (queueIndex === from) {
    nextIdx = to;
  } else if (from < queueIndex && to >= queueIndex) {
    nextIdx -= 1;
  } else if (from > queueIndex && to <= queueIndex) {
    nextIdx += 1;
  }
  return { queueIds: next, queueIndex: nextIdx };
}

export function moveQueueItemToNext(
  queueIds: string[],
  queueIndex: number,
  from: number
): { queueIds: string[]; queueIndex: number } {
  if (from < 0 || from >= queueIds.length || from === queueIndex) {
    return { queueIds, queueIndex };
  }
  const target = from < queueIndex ? queueIndex : Math.min(queueIds.length - 1, queueIndex + 1);
  return moveQueueItemInArray(queueIds, queueIndex, from, target);
}

export function shuffleRemainingQueueIds(
  queueIds: string[],
  queueIndex: number,
  rng: () => number = Math.random
): string[] {
  const splitAt = Math.max(0, queueIndex + 1);
  if (splitAt >= queueIds.length - 1) return [...queueIds];
  const prefix = queueIds.slice(0, splitAt);
  const rest = queueIds.slice(splitAt);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = rest[i]!;
    rest[i] = rest[j]!;
    rest[j] = tmp;
  }
  return [...prefix, ...rest];
}
