export interface LRUCacheOptions<K, V> {
  maxEntries: number;
  maxBytes?: number;
  ttlMs?: number;
  sizeOf?: (value: V, key: K) => number;
  onEvict?: (key: K, value: V) => void;
}

interface CacheEntry<V> {
  value: V;
  bytes: number;
  expiresAt: number | null;
}

export class LRUCache<K, V> {
  private map = new Map<K, CacheEntry<V>>();
  private totalBytes = 0;
  private readonly maxEntries: number;
  private readonly maxBytes: number | null;
  private readonly ttlMs: number | null;
  private readonly sizeOf: (value: V, key: K) => number;
  private readonly onEvict?: (key: K, value: V) => void;

  constructor(options: LRUCacheOptions<K, V>) {
    this.maxEntries = Math.max(1, options.maxEntries);
    this.maxBytes = options.maxBytes ?? null;
    this.ttlMs = options.ttlMs ?? null;
    this.sizeOf = options.sizeOf ?? (() => 1);
    this.onEvict = options.onEvict;
  }

  get size(): number {
    return this.map.size;
  }

  get bytes(): number {
    return this.totalBytes;
  }

  get(key: K): V | undefined {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt !== null && entry.expiresAt <= Date.now()) {
      this.delete(key);
      return undefined;
    }
    // Refresh recency
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.value;
  }

  has(key: K): boolean {
    return this.get(key) !== undefined;
  }

  set(key: K, value: V, customTtlMs?: number): void {
    if (this.map.has(key)) {
      const old = this.map.get(key)!;
      this.totalBytes -= old.bytes;
      this.map.delete(key);
      if (old.value !== value) {
        this.onEvict?.(key, old.value);
      }
    }

    const bytes = Math.max(0, this.sizeOf(value, key));
    const ttl = customTtlMs ?? this.ttlMs;
    const entry: CacheEntry<V> = {
      value,
      bytes,
      expiresAt: ttl !== null ? Date.now() + ttl : null,
    };

    this.map.set(key, entry);
    this.totalBytes += bytes;
    this.evictIfNeeded();
  }

  delete(key: K): boolean {
    const entry = this.map.get(key);
    if (!entry) return false;
    this.map.delete(key);
    this.totalBytes -= entry.bytes;
    this.onEvict?.(key, entry.value);
    return true;
  }

  pruneExpired(): number {
    const now = Date.now();
    let removed = 0;
    for (const [key, entry] of Array.from(this.map.entries())) {
      if (entry.expiresAt !== null && entry.expiresAt <= now) {
        this.delete(key);
        removed++;
      }
    }
    return removed;
  }

  trimToRatio(ratio: number): number {
    const target = Math.max(0, Math.floor(this.map.size * Math.min(1, Math.max(0, ratio))));
    let removed = 0;
    while (this.map.size > target) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey === undefined) break;
      this.delete(oldestKey);
      removed++;
    }
    return removed;
  }

  clear(): void {
    for (const [key, entry] of Array.from(this.map.entries())) {
      this.onEvict?.(key, entry.value);
    }
    this.map.clear();
    this.totalBytes = 0;
  }

  private evictIfNeeded(): void {
    while (
      this.map.size > this.maxEntries ||
      (this.maxBytes !== null && this.totalBytes > this.maxBytes && this.map.size > 1)
    ) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey === undefined) break;
      this.delete(oldestKey);
    }
  }
}
