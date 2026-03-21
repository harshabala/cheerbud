import { logger } from "./logger.js";

export function validateEnv() {
  const port = process.env.PORT;
  if (port !== undefined && (isNaN(Number(port)) || Number(port) <= 0)) {
    logger.error("PORT must be a positive number", { value: port });
    process.exit(1);
  }

  const integrations = [];

  if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) {
    integrations.push("Google Fit");
  } else {
    logger.warn("Google Fit integration disabled — GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET not set");
  }

  if (process.env.APPLE_HEALTH_INGEST_KEY) {
    integrations.push("Apple Health");
  } else {
    logger.warn("Apple Health ingest key not set — endpoint will accept unauthenticated requests");
  }

  if (integrations.length > 0) {
    logger.info("Available integrations", { integrations });
  }
}
