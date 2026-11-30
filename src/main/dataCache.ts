// The data cache behind tarkovData.ts, kept free of Electron so the tests can run it.
//
// - Fresh data (younger than maxAge) is returned straight away.
// - Old data is also returned straight away, and a refresh starts in the background, so a price
//   check never waits for a download once the overlay has data.
// - With no data at all, the call waits for the download.
// - If a background refresh fails, the old data stays and the next try waits RETRY_MS.

export interface CacheEntry<T = unknown> {
  at: number;
  value: T;
}

export interface CacheStore {
  read(key: string): Promise<CacheEntry | null>;
  write(key: string, entry: CacheEntry): Promise<void>;
}

export interface Result<T> {
  value: T | null;
  error: string | null;
}

const RETRY_MS = 5 * 60_000;

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

export function createCache(store: CacheStore, now: () => number = Date.now) {
  const mem = new Map<string, CacheEntry>();
  const reading = new Map<string, Promise<CacheEntry | null>>();
  const inFlight = new Map<string, Promise<CacheEntry>>();
  const failed = new Map<string, { at: number; error: string }>();

  /** From memory, else from disk (read once even when several panels ask at the same time). */
  async function load(key: string): Promise<CacheEntry | null> {
    const hit = mem.get(key);
    if (hit) return hit;
    let job = reading.get(key);
    if (!job) {
      job = store.read(key).catch(() => null);
      reading.set(key, job);
    }
    const entry = await job;
    reading.delete(key);
    if (entry && !mem.has(key)) mem.set(key, entry);
    return mem.get(key) ?? null;
  }

  /** Downloads once even when several callers ask at the same time. */
  function refresh<T>(key: string, fetcher: () => Promise<T>): Promise<CacheEntry> {
    let job = inFlight.get(key);
    if (!job) {
      job = (async () => {
        try {
          const entry: CacheEntry = { at: now(), value: await fetcher() };
          mem.set(key, entry);
          failed.delete(key);
          await store.write(key, entry).catch(() => undefined);
          return entry;
        } catch (err) {
          failed.set(key, { at: now(), error: message(err) });
          throw err;
        }
      })();
      inFlight.set(key, job);
      job.finally(() => inFlight.delete(key)).catch(() => undefined);
    }
    return job;
  }

  async function cached<T>(key: string, maxAgeMs: number, fetcher: () => Promise<T>): Promise<Result<T>> {
    const entry = await load(key);
    if (entry && now() - entry.at < maxAgeMs) return { value: entry.value as T, error: null };
    if (entry) {
      const fail = failed.get(key);
      if (!fail || now() - fail.at >= RETRY_MS) refresh(key, fetcher).catch(() => undefined);
      return { value: entry.value as T, error: fail?.error ?? null };
    }
    try {
      return { value: (await refresh(key, fetcher)).value as T, error: null };
    } catch (err) {
      return { value: null, error: message(err) };
    }
  }

  /** Resolves once any background refresh of `key` is done (for tests). */
  const settled = (key: string) => (inFlight.get(key) ?? Promise.resolve()).then(() => undefined, () => undefined);

  return { cached, settled };
}

/** The first source that has the data; sources answer null for "not there", or throw. */
export async function fromFirst<T>(sources: (() => Promise<T | null>)[]): Promise<T> {
  let last: unknown = new Error("no data source");
  for (const source of sources) {
    try {
      const v = await source();
      if (v != null) return v;
    } catch (err) {
      last = err;
    }
  }
  throw last;
}
