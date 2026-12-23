type CacheEntry<T> = { expiresAt: number; value: T };

const stores = new Map<string, Map<string, CacheEntry<unknown>>>();

export function readMemoryCache<T>(namespace: string, key: string): T | undefined {
  const bucket = stores.get(namespace);
  const entry = bucket?.get(key);
  if (!entry) return undefined;
  if (Date.now() > entry.expiresAt) {
    bucket?.delete(key);
    return undefined;
  }
  return entry.value as T;
}

export function writeMemoryCache<T>(
  namespace: string,
  key: string,
  value: T,
  ttlMs: number
): void {
  let bucket = stores.get(namespace);
  if (!bucket) {
    bucket = new Map();
    stores.set(namespace, bucket);
  }
  bucket.set(key, { value, expiresAt: Date.now() + ttlMs });
}