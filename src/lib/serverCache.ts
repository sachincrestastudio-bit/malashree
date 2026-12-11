interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const globalCache = globalThis as typeof globalThis & {
  __malashreeServerCache?: Map<string, CacheEntry<any>>;
  __malashreeInflight?: Map<string, Promise<any>>;
};

function getStore() {
  if (!globalCache.__malashreeServerCache) {
    globalCache.__malashreeServerCache = new Map();
  }
  return globalCache.__malashreeServerCache;
}

function getInflight() {
  if (!globalCache.__malashreeInflight) {
    globalCache.__malashreeInflight = new Map();
  }
  return globalCache.__malashreeInflight;
}

/**
 * In-memory TTL cache with request deduplication (coalescing concurrent identical queries).
 */
export async function getCached<T>(
  key: string,
  ttlMs: number,
  fetcher: () => Promise<T>
): Promise<T> {
  const store = getStore();
  const now = Date.now();
  const hit = store.get(key);

  if (hit && hit.expiresAt > now) {
    return hit.value as T;
  }

  const inflight = getInflight();
  const existingPromise = inflight.get(key);
  if (existingPromise) {
    return existingPromise as Promise<T>;
  }

  const promise = fetcher()
    .then((value) => {
      store.set(key, { value, expiresAt: Date.now() + ttlMs });
      inflight.delete(key);
      return value;
    })
    .catch((err) => {
      inflight.delete(key);
      throw err;
    });

  inflight.set(key, promise);
  return promise;
}

/**
 * Invalidates all cached entries matching a key prefix (or clears entire cache if omitted).
 */
export function invalidateCache(prefix?: string) {
  const store = getStore();
  if (!prefix) {
    store.clear();
    return;
  }
  for (const key of store.keys()) {
    if (key.startsWith(prefix)) {
      store.delete(key);
    }
  }
}
