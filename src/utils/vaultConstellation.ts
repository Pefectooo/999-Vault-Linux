import type { AudioTrack } from '../types';
import type { VaultCompletionSummary } from './vaultExplorer';

export type VaultMapLens = 'all' | 'owned' | 'missing' | 'unsurfaced';

export interface ConstellationNode {
  id: string;
  kind: 'era' | 'producer';
  label: string;
  shortLabel: string;
  sublabel: string;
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
}

export function normalizeVaultEraCode(raw: string | null | undefined): string {
  const up = (raw ?? '').trim().toUpperCase();
  if (up === 'HIH999' || up === 'HIH 999') return 'HIH';
  if (up === 'JW 999') return 'JW999';
  if (up === 'GB&GR') return 'GBGR';
  if (up === 'ND </3') return 'ND';
  return up;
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
  { name: 'Sidepce', eras: ['JUTE', 'AFF', 'JW999', 'ND'], accent: '#818cf8' },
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
  const height = 640;

  // Map local tracks & unheard counts by normalized eraCode and by producer
  const localByEra = new Map<string, AudioTrack[]>();
  const localByProducer = new Map<string, AudioTrack[]>();

  for (const t of tracks) {
    const code = normalizeVaultEraCode(t.eraCode);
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
    }
  }

  const eras = completion.eras;
  const eraCount = Math.max(1, eras.length);
  const marginX = 96;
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
    const archLift = Math.round(Math.sin(t * Math.PI) * 26);
    const y = upperLane ? 238 - archLift : 408 + Math.round(archLift * 0.45);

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
          ? `${era.obtainablePercent}% · ${era.ownedCount}/${era.totalCount}`
          : `${era.localCount} local`;
      lensActive = true;
    }

    const node: ConstellationNode = {
      id: `era:${era.eraCode}`,
      kind: 'era',
      label: era.name,
      shortLabel: era.shortName,
      sublabel: era.dateSpan || era.eraCode,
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
      eraCode: era.eraCode,
    };

    eraNodes.push(node);
    eraNodeByCode.set(era.eraCode, node);
  });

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

  // Split producers evenly into top orbital band (y ~ 84) and bottom orbital band (y ~ 558)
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
      // Blend ideal era-centroid X with uniform slot X to eliminate collisions while keeping proximity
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

      const pNode: ConstellationNode = {
        id: nodeId,
        kind: 'producer',
        label: cand.name,
        shortLabel: cand.name,
        sublabel: cand.eras.slice(0, 3).join(' · '),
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
        producerName: cand.name,
        isCanonicalFallback: cand.isCanonicalFallback,
      };

      producerNodes.push(pNode);

      for (const eraNode of linkedNodes) {
        eraNode.connectedNodeIds.push(pNode.id);
        edges.push({
          id: `link:${pNode.id}->${eraNode.id}`,
          fromId: pNode.id,
          toId: eraNode.id,
          kind: 'era-producer',
          weight: Math.max(1, Math.min(4, Math.ceil(cand.localCount / 4))),
          accent: cand.accent,
        });
      }
    });
  };

  placeBand(topBand, 78, 1);
  placeBand(bottomBand, 558, -1);

  return {
    width,
    height,
    nodes: [...eraNodes, ...producerNodes],
    edges,
    stars: generateStarfield(width, height, 58),
  };
}
