export function createRateLimiter({ windowMs, maxHits, keyFn }) {
  const hits = new Map();

  function cleanup() {
    const now = Date.now();
    for (const [key, times] of hits) {
      const recent = times.filter(t => now - t < windowMs);
      if (recent.length === 0) hits.delete(key);
      else hits.set(key, recent);
    }
  }

  return function rateLimit(req) {
    cleanup();
    const key = keyFn(req);
    const now = Date.now();
    const times = hits.get(key) || [];
    const recent = times.filter(t => now - t < windowMs);
    if (recent.length >= maxHits) return false;
    recent.push(now);
    hits.set(key, recent);
    return true;
  };
}
