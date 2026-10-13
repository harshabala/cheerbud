// Security headers (a small in-house subset of what helmet provides) and a Host check.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'"
].join("; ");

export function securityHeaders(_req, res, next) {
  res.setHeader("Content-Security-Policy", CSP);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
  res.removeHeader("X-Powered-By");
  next();
}

export function noStoreApi(_req, res, next) {
  res.setHeader("Cache-Control", "no-store");
  next();
}

// Optional DNS-rebinding defence: when CHEERBUD_ALLOWED_HOSTS is set (comma separated host names,
// without port), requests with any other Host header are rejected.
export function createHostGuard(allowedHosts) {
  const allowed = new Set((allowedHosts || "").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean));
  return (req, res, next) => {
    if (allowed.size === 0) return next();
    const host = String(req.headers.host || "").toLowerCase().replace(/:\d+$/, "").replace(/^\[|\]$/g, "");
    if (!allowed.has(host)) return res.status(421).json({ error: "Unrecognized host" });
    return next();
  };
}
