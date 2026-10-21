import multer from "multer";

export function securityHeaders(_req, res, next) {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Opener-Policy": "same-origin"
  });
  next();
}

export function requireRateLimit(limiter) {
  return (req, res, next) => {
    if (!limiter(req)) {
      return res.status(429).json({ error: "Too many requests. Try again later." });
    }
    next();
  };
}

export function apiNotFound(_req, res) {
  res.status(404).json({ error: "Not found" });
}

// Known client errors keep their status and message; anything else is logged
// and reported as a generic 500 so internals do not leak to the browser.
export function errorHandler(error, _req, res, _next) {
  if (error instanceof multer.MulterError || error.code === "UNSUPPORTED_FILE_TYPE") {
    res.status(400).json({ error: error.message });
    return;
  }

  const status = Number(error.status || error.statusCode);
  if (status >= 400 && status < 500) {
    res.status(status).json({ error: error.expose === false ? "Bad request" : error.message });
    return;
  }

  console.error("[server] Unhandled error:", error);
  res.status(500).json({ error: "Internal server error" });
}
