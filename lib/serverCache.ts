// Shared server-side cache with in-flight dedupe and stale-on-error.
// Protects the free Open-Meteo quota: all visitors share one upstream fetch
// per key per TTL, and a 429/outage serves the last good payload (labeled
// stale) instead of an error screen. Complements Next fetch cache + CDN.
interface Entry<T> { at: number; data: T }
const store = new Map<string, Entry<unknown>>();
const inflight = new Map<string, Promise<unknown>>();

export async function cached<T>(
  key: string,
  ttlMs: number,
  fetcher: () => Promise<T>,
): Promise<{ data: T; updatedAt: number; stale: boolean }> {
  const hit = store.get(key) as Entry<T> | undefined;
  if (hit && Date.now() - hit.at < ttlMs) return { data: hit.data, updatedAt: hit.at, stale: false };
  let p = inflight.get(key) as Promise<T> | undefined;
  if (!p) {
    p = fetcher()
      .then((data) => { store.set(key, { at: Date.now(), data }); return data; })
      .finally(() => inflight.delete(key));
    inflight.set(key, p);
  }
  try {
    const data = await p;
    return { data, updatedAt: (store.get(key) as Entry<T>).at, stale: false };
  } catch (e) {
    if (hit) return { data: hit.data, updatedAt: hit.at, stale: true };
    throw e;
  }
}
