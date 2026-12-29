import { normalizeEraCode, resolveCanonicalEra } from '../constants/eras';
import type { AudioTrack } from '../types';
import type { VaultCompletionSummary } from './vaultExplorer';

export type VaultMapLens = 'all' | 'owned' | 'missing' | 'unsurfaced';

export interface ConstellationTopProducer {
  name: string;
  count: number;
}

export interface ConstellationNotableTrack {
  id: string;
  title: string;
  owned: boolean;
  status: string;
}

export interface ConstellationTimelineMarker {
  year: string;
  x: number;
  eraCount: number;
}

export interface ConstellationNode {
  id: string;
  kind: 'era' | 'producer';
  label: string;
  shortLabel: string;
  sublabel: string;
  yearTag: string;
  x: number;
  y: number;
  radius: number;
  accent: string;
  coveragePct: number;
  localCount: number;
  unheardCount: number;
  ownedCount: number;
  missingObtainableCount: number;
  unsurfacedCount: number;
  totalCount: number;
  lensValue: number;
  lensCaption: string;
  lensActive: boolean;
  connectedNodeIds: string[];
  topProducers: ConstellationTopProducer[];
  notableTracks: ConstellationNotableTrack[];
  eraCode?: string;
  producerName?: string;
  isCanonicalFallback?: boolean;
}

export interface ConstellationEdge {
  id: string;
  fromId: string;
  toId: string;
  kind: 'timeline' | 'era-producer';
  weight: number;
  trackCount: number;
  accent: string;
}

export interface BackgroundStar {
  x: number;
  y: number;
  r: number;
  opacity: number;
}

export interface VaultConstellationGraph {
  width: number;
  height: number;
  nodes: ConstellationNode[];
  edges: ConstellationEdge[];
  stars: BackgroundStar[];
  timelineMarkers: ConstellationTimelineMarker[];
}

export function normalizeVaultEraCode(raw: string | null | undefined): string {
  return normalizeEraCode(raw);
}

const CANONICAL_PRODUCERS: Array<{
  name: string;
  eras: string[];
  accent: string;
}> = [
  { name: 'Nick Mira', eras: ['JW999', 'GBGR', 'DRFL', 'OUT', 'POST'], accent: '#60a5fa' },
  { name: 'DT', eras: ['GBGR', 'WOD', 'DRFL', 'OUT'], accent: '#a78bfa' },
  { name: 'Maxlord', eras: ['OUT', 'POST'], accent: '#f472b6' },
  { name: 'Wheezy', eras: ['WOD', 'DRFL'], accent: '#fb923c' },
  { name: 'Metro Boomin', eras: ['WOD', 'OUT'], accent: '#f43f5e' },
  { name: 'Southside', eras: ['WOD', 'DRFL', 'OUT'], accent: '#ef4444' },
  { name: 'Purps', eras: ['DRFL', 'OUT'], accent: '#c084fc' },
  { name: 'Benny Blanco', eras: ['GBGR', 'POST'], accent: '#34d399' },
  { name: 'Charlie Handsome', eras: ['DRFL', 'OUT', 'POST'], accent: '#facc15' },
  { name: 'Rex Kudo', eras: ['OUT', 'POST'], accent: '#38bdf8' },
  { name: 'Sidepce', eras: ['WIL', 'JUTE', 'AFF', 'JW999', 'ND'], accent: '#818cf8' },
  { name: 'Gezin', eras: ['GBGR', 'WOD', 'DRFL'], accent: '#fbbf24' },
];

const PRODUCER_PALETTE = [
  '#60a5fa',
  '#a78bfa',
  '#34d399',
  '#fb923c',
  '#f472b6',
  '#38bdf8',
  '#facc15',
  '#c084fc',
  '#fb7185',
  '#2dd4bf',
];

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function generateStarfield(width: number, height: number, count: number): BackgroundStar[] {
  const stars: BackgroundStar[] = [];
  let seed = hashString('999-vault-constellation-stars');
  for (let i = 0; i < count; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const x = 24 + (seed % (width - 48));
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const y = 24 + (seed % (height - 48));
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const r = 0.8 + ((seed % 14) / 10);
    const opacity = 0.14 + ((seed % 32) / 100);
    stars.push({ x, y, r, opacity });
  }
  return stars;
}

function extractPrimaryYear(dateSpan: string, eraCode: string): string {
  if (eraCode === 'WIL') return '2015';
  if (eraCode === 'JUTE') return '2016';
  if (eraCode === 'POST') return '2020+';
  const match = /\b(20\d{2})\b/.exec(dateSpan);
  return match?.[1] ?? '';
}

/**
 * Deterministic SVG Constellation layout builder for the 12 Juice WRLD eras
 * and orbiting Producer satellites. Supports 4 interactive status lenses.
 */
export function buildVaultConstellationGraph(params: {
  completion: VaultCompletionSummary;
  tracks: AudioTrack[];
  trackPlays: Record<string, number>;
  lens: VaultMapLens;
}): VaultConstellationGraph {
  const { completion, tracks, trackPlays, lens } = params;
  const width = 1200;
  const height = 660;

  // Map local tracks & producer pairs by canonical eraCode
  const localByEra = new Map<string, AudioTrack[]>();
  const localByProducer = new Map<string, AudioTrack[]>();
  const eraProducerCounts = new Map<string, Map<string, { name: string; count: number }>>();

  for (const t of tracks) {
    const resolved = resolveCanonicalEra({
      eraCode: t.eraCode,
      eraName: t.eraName,
      projectName: t.projectName,
      album: t.album,
      artist: t.artist,
      title: t.title,
      releasedDate: t.releasedDate,
      recordedDate: t.recordedDate,
      year: t.year,
    });
    const code = normalizeVaultEraCode(resolved.eraCode);
    if (code) {
      const list = localByEra.get(code);
      if (list) list.push(t);
      else localByEra.set(code, [t]);
    }
    for (const p of t.producers ?? []) {
      const clean = (typeof p === 'string' ? p : p.name).trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      const list = localByProducer.get(key);
      if (list) list.push(t);
      else localByProducer.set(key, [t]);

      if (code) {
        let ep = eraProducerCounts.get(code);
        if (!ep) {
          ep = new Map();
          eraProducerCounts.set(code, ep);
        }
        const prev = ep.get(key);
        if (prev) prev.count++;
        else ep.set(key, { name: clean, count: 1 });
      }
    }
  }

  const eras = completion.eras;
  const eraCount = Math.max(1, eras.length);
  const marginX = 94;
  const spanX = width - marginX * 2;
  const maxCatalogCount = Math.max(1, ...eras.map((e) => Math.max(e.totalCount, e.localCount)));

  const eraNodes: ConstellationNode[] = [];
  const eraNodeByCode = new Map<string, ConstellationNode>();
  const edges: ConstellationEdge[] = [];

  // 1. Place the 12 Era stars along an alternating chronological wave
  eras.forEach((era, idx) => {
    const t = eraCount > 1 ? idx / (eraCount - 1) : 0.5;
    const x = Math.round(marginX + t * spanX);
    // Gentle double-tier celestial arc for clear vertical separation of labels
    const upperLane = idx % 2 === 0;
    const archLift = Math.round(Math.sin(t * Math.PI) * 24);
    const y = upperLane ? 236 - archLift : 418 + Math.round(archLift * 0.42);

    const localList = localByEra.get(era.eraCode) ?? [];
    const unheardCount = localList.filter((tr) => (trackPlays[tr.id] ?? 0) === 0).length;
    const missingObtainableCount = era.missingSongs.filter(
      (s) => s.status === 'released' || s.status === 'leaked'
    ).length;

    const volumeNorm = Math.sqrt(Math.max(1, era.totalCount || era.localCount) / maxCatalogCount);
    const baseRadius = Math.round(16 + volumeNorm * 14); // 16..30px

    let lensValue = era.obtainablePercent;
    let lensCaption = `${era.obtainablePercent}%`;
    let lensActive = true;

    if (lens === 'owned') {
      lensValue = Math.max(era.ownedCount, era.localCount);
      lensCaption = `${lensValue} owned`;
      lensActive = lensValue > 0;
    } else if (lens === 'missing') {
      lensValue = missingObtainableCount;
      lensCaption = `${missingObtainableCount} missing`;
      lensActive = missingObtainableCount > 0;
    } else if (lens === 'unsurfaced') {
      lensValue = era.unsurfacedCount;
      lensCaption = `${era.unsurfacedCount} grails`;
      lensActive = era.unsurfacedCount > 0;
    } else {
      lensCaption =
        era.totalCount > 0
          ? `${era.ownedCount}/${era.totalCount} · ${era.obtainablePercent}%`
          : `${era.localCount} local`;
      lensActive = true;
    }

    // Per-era top producers (local tagged first, supplemented by canonical era producers)
    const prodMap = eraProducerCounts.get(era.eraCode);
    const localTopProducers: ConstellationTopProducer[] = prodMap
      ? Array.from(prodMap.values())
          .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
          .slice(0, 4)
      : [];
    const topProducers: ConstellationTopProducer[] =
      localTopProducers.length > 0
        ? localTopProducers
        : CANONICAL_PRODUCERS.filter((cp) => cp.eras.includes(era.eraCode))
            .slice(0, 3)
            .map((cp) => ({ name: cp.name, count: 0 }));

    // Notable tracks: top played/rated owned local tracks, topped up with prominent catalog entries
    const sortedOwned = [...localList].sort(
      (a, b) =>
        (trackPlays[b.id] ?? 0) - (trackPlays[a.id] ?? 0) ||
        (b.rating ?? 0) - (a.rating ?? 0) ||
        a.title.localeCompare(b.title)
    );
    const notableTracks: ConstellationNotableTrack[] = sortedOwned.slice(0, 3).map((tr) => ({
      id: tr.id,
      title: tr.title,
      owned: true,
      status: tr.status ?? 'local',
    }));
    if (notableTracks.length < 3) {
      for (const ms of era.missingSongs) {
        if (notableTracks.length >= 3) break;
        notableTracks.push({
          id: ms.id,
          title: ms.title,
          owned: false,
          status: ms.status,
        });
      }
    }

    const yearTag = extractPrimaryYear(era.dateSpan, era.eraCode);

    const node: ConstellationNode = {
      id: `era:${era.eraCode}`,
      kind: 'era',
      label: era.name,
      shortLabel: era.shortName,
      sublabel: era.dateSpan || era.eraCode,
      yearTag,
      x,
      y,
      radius: baseRadius,
      accent: era.accent,
      coveragePct: era.obtainablePercent,
      localCount: localList.length,
      unheardCount,
      ownedCount: era.ownedCount,
      missingObtainableCount,
      unsurfacedCount: era.unsurfacedCount,
      totalCount: era.totalCount,
      lensValue,
      lensCaption,
      lensActive,
      connectedNodeIds: [],
      topProducers,
      notableTracks,
      eraCode: era.eraCode,
    };

    eraNodes.push(node);
    eraNodeByCode.set(era.eraCode, node);
  });

  // Build chronological timeline year band markers from placed era nodes
  const yearBuckets = new Map<string, number[]>();
  for (const node of eraNodes) {
    if (!node.yearTag) continue;
    const xs = yearBuckets.get(node.yearTag);
    if (xs) xs.push(node.x);
    else yearBuckets.set(node.yearTag, [node.x]);
  }
  const timelineMarkers: ConstellationTimelineMarker[] = Array.from(yearBuckets.entries()).map(
    ([year, xs]) => ({
      year,
      x: Math.round(xs.reduce((sum, val) => sum + val, 0) / xs.length),
      eraCount: xs.length,
    })
  );

  // Chronological timeline spine edges between consecutive eras
  for (let i = 0; i < eraNodes.length - 1; i++) {
    const a = eraNodes[i]!;
    const b = eraNodes[i + 1]!;
    a.connectedNodeIds.push(b.id);
    b.connectedNodeIds.push(a.id);
    edges.push({
      id: `timeline:${a.id}->${b.id}`,
      fromId: a.id,
      toId: b.id,
      kind: 'timeline',
      weight: 1,
      trackCount: 0,
      accent: a.accent,
    });
  }

  // 2. Build Producer Satellite Nodes (real local producers first, canonical archive fallback if sparse)
  interface ProducerCandidate {
    name: string;
    eras: string[];
    localCount: number;
    unheardCount: number;
    accent: string;
    isCanonicalFallback: boolean;
  }

  const producerCandidates: ProducerCandidate[] = [];
  const seenProducers = new Set<string>();

  for (let i = 0; i < completion.producers.length && producerCandidates.length < 12; i++) {
    const p = completion.producers[i]!;
    const key = p.name.trim().toLowerCase();
    if (!key || seenProducers.has(key)) continue;
    seenProducers.add(key);

    const normalizedEras = Array.from(
      new Set(p.eras.map((e) => normalizeVaultEraCode(e)).filter((c) => eraNodeByCode.has(c)))
    );
    const localList = localByProducer.get(key) ?? [];
    const unheardCount = localList.filter((tr) => (trackPlays[tr.id] ?? 0) === 0).length;

    producerCandidates.push({
      name: p.name,
      eras: normalizedEras.length > 0 ? normalizedEras : ['DRFL'],
      localCount: Math.max(p.trackCount, localList.length),
      unheardCount,
      accent: PRODUCER_PALETTE[i % PRODUCER_PALETTE.length]!,
      isCanonicalFallback: false,
    });
  }

  // Supplement with iconic canonical Juice WRLD producers if user has fewer than 8 tagged local producers
  if (producerCandidates.length < 8) {
    for (const cp of CANONICAL_PRODUCERS) {
      if (producerCandidates.length >= 10) break;
      const key = cp.name.toLowerCase();
      if (seenProducers.has(key)) continue;
      seenProducers.add(key);

      const localList = localByProducer.get(key) ?? [];
      const unheardCount = localList.filter((tr) => (trackPlays[tr.id] ?? 0) === 0).length;
      const linkedEras = cp.eras.filter((c) => eraNodeByCode.has(c));

      producerCandidates.push({
        name: cp.name,
        eras: linkedEras.length > 0 ? linkedEras : ['DRFL'],
        localCount: localList.length,
        unheardCount,
        accent: cp.accent,
        isCanonicalFallback: localList.length === 0,
      });
    }
  }

  // Split producers evenly into top orbital band (y ~ 78) and bottom orbital band (y ~ 574)
  // sorted by their centroid X across connected eras so connecting lines minimize crossings
  const scoredProducers = producerCandidates.map((cand) => {
    const linkedNodes = cand.eras
      .map((code) => eraNodeByCode.get(code))
      .filter((n): n is ConstellationNode => Boolean(n));
    const avgX =
      linkedNodes.length > 0
        ? linkedNodes.reduce((sum, n) => sum + n.x, 0) / linkedNodes.length
        : width / 2;
    return { cand, linkedNodes, avgX };
  });

  scoredProducers.sort((a, b) => a.avgX - b.avgX);

  const topBand: typeof scoredProducers = [];
  const bottomBand: typeof scoredProducers = [];
  scoredProducers.forEach((entry, idx) => {
    if (idx % 2 === 0) topBand.push(entry);
    else bottomBand.push(entry);
  });

  const producerNodes: ConstellationNode[] = [];

  const placeBand = (band: typeof scoredProducers, baseY: number, staggerSign: 1 | -1) => {
    const count = band.length;
    if (count === 0) return;
    const minX = 110;
    const maxX = width - 110;
    const step = count > 1 ? (maxX - minX) / (count - 1) : 0;

    band.forEach(({ cand, linkedNodes }, idx) => {
      const slotX = count > 1 ? minX + idx * step : width / 2;
      const x = Math.round(slotX * 0.72 + Math.max(minX, Math.min(maxX, linkedNodes[0]?.x ?? slotX)) * 0.28);
      const y = baseY + (idx % 2 === 0 ? 0 : staggerSign * 26);

      const nodeId = `prod:${cand.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
      const radius = Math.min(14, Math.max(9, 9 + Math.floor(Math.sqrt(cand.localCount))));

      const lensActive =
        lens === 'owned'
          ? cand.localCount > 0
          : lens === 'unsurfaced'
            ? linkedNodes.some((n) => n.unsurfacedCount > 0)
            : lens === 'missing'
              ? linkedNodes.some((n) => n.missingObtainableCount > 0)
              : true;

      const lensCaption =
        cand.localCount > 0 ? `${cand.localCount} local` : `${cand.eras.length} eras`;

      const prodTracks = [...(localByProducer.get(cand.name.toLowerCase()) ?? [])].sort(
        (a, b) => (trackPlays[b.id] ?? 0) - (trackPlays[a.id] ?? 0) || a.title.localeCompare(b.title)
      );

      const pNode: ConstellationNode = {
        id: nodeId,
        kind: 'producer',
        label: cand.name,
        shortLabel: cand.name,
        sublabel: cand.eras.slice(0, 4).join(' · '),
        yearTag: `${cand.eras.length} eras`,
        x,
        y,
        radius,
        accent: cand.accent,
        coveragePct: cand.localCount > 0 ? 100 : 0,
        localCount: cand.localCount,
        unheardCount: cand.unheardCount,
        ownedCount: cand.localCount,
        missingObtainableCount: 0,
        unsurfacedCount: 0,
        totalCount: cand.localCount,
        lensValue: cand.localCount,
        lensCaption,
        lensActive,
        connectedNodeIds: linkedNodes.map((n) => n.id),
        topProducers: [],
        notableTracks: prodTracks.slice(0, 3).map((tr) => ({
          id: tr.id,
          title: tr.title,
          owned: true,
          status: tr.status ?? 'local',
        })),
        producerName: cand.name,
        isCanonicalFallback: cand.isCanonicalFallback,
      };

      producerNodes.push(pNode);

      const prodKey = cand.name.toLowerCase();
      for (const eraNode of linkedNodes) {
        eraNode.connectedNodeIds.push(pNode.id);
        const sharedCount = eraNode.eraCode
          ? eraProducerCounts.get(eraNode.eraCode)?.get(prodKey)?.count ?? 0
          : 0;
        const effectiveCount = Math.max(sharedCount, cand.localCount > 0 ? 1 : 0);
        edges.push({
          id: `link:${pNode.id}->${eraNode.id}`,
          fromId: pNode.id,
          toId: eraNode.id,
          kind: 'era-producer',
          weight: Math.max(1, Math.min(5, 1 + Math.floor(Math.sqrt(effectiveCount)))),
          trackCount: sharedCount,
          accent: cand.accent,
        });
      }
    });
  };

  placeBand(topBand, 78, 1);
  placeBand(bottomBand, 574, -1);

  return {
    width,
    height,
    nodes: [...eraNodes, ...producerNodes],
    edges,
    stars: generateStarfield(width, height, 64),
    timelineMarkers,
  };
}

