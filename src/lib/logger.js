// Minimal structured JSON logger. One JSON object per line on stdout/stderr.
// Values under sensitive keys are always redacted so secrets and health data never reach logs.
const SENSITIVE = /pin|token|key|secret|password|authorization|session|cookie|notes|pepper/i;

export function redact(value, depth = 0) {
  if (depth > 4 || value == null) return value;
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => redact(v, depth + 1));
  if (typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = SENSITIVE.test(k) ? "[redacted]" : redact(v, depth + 1);
    }
    return out;
  }
  return value;
}

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };

function write(level, msg, fields) {
  const threshold = LEVELS[process.env.CHEERBUD_LOG_LEVEL] ?? LEVELS.info;
  if (LEVELS[level] < threshold) return;
  if (process.env.NODE_ENV === "test" && !process.env.CHEERBUD_LOG_IN_TEST) return;
  const line = JSON.stringify({ time: new Date().toISOString(), level, msg, ...redact(fields || {}) });
  (level === "error" || level === "warn" ? process.stderr : process.stdout).write(`${line}\n`);
}

export const logger = {
  debug: (msg, fields) => write("debug", msg, fields),
  info: (msg, fields) => write("info", msg, fields),
  warn: (msg, fields) => write("warn", msg, fields),
  error: (msg, fields) => write("error", msg, fields)
};

export function errorFields(err) {
  return { error: err?.message || String(err), code: err?.code };
}
