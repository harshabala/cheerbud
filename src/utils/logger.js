function formatLog(level, message, meta = {}) {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    message,
    ...(Object.keys(meta).length > 0 ? meta : {}),
  };
  return JSON.stringify(entry);
}

export const logger = {
  info(message, meta) {
    console.log(formatLog("INFO", message, meta));
  },
  warn(message, meta) {
    console.warn(formatLog("WARN", message, meta));
  },
  error(message, meta) {
    console.error(formatLog("ERROR", message, meta));
  },
};
