export function createRateLimiter({ windowMs, maxHits, keyFn }) {
  const hits = new Map();
  let lastCleanup = 0;

  function cleanup(now) {
    // Prune at most once per window so the check stays O(1) on the hot path.
    if (now - lastCleanup < windowMs) return;
    lastCleanup = now;
    for (const [key, times] of hits) {
      const recent = times.filter((t) => now - t < windowMs);
      if (recent.length === 0) hits.delete(key);
      else hits.set(key, recent);
    }
  }

  return function rateLimit(req) {
    const now = Date.now();
    cleanup(now);
    const key = keyFn(req);
    const recent = (hits.get(key) || []).filter((t) => now - t < windowMs);
    if (recent.length >= maxHits) {
      hits.set(key, recent);
      return false;
    }
    recent.push(now);
    hits.set(key, recent);
    return true;
  };
}
