#!/usr/bin/env node
// Pre-deploy checks. Exits non-zero when something would stop the app from running safely.
import { promises as fs } from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { resolveStorageDir } from "./lib.mjs";

dotenv.config();
const problems = [];
const warnings = [];

const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 20 || (major === 20 && minor < 11)) problems.push(`Node ${process.versions.node} is too old; need >= 20.11`);

const pepper = process.env.CHEERBUD_PEPPER;
if (!pepper) warnings.push("CHEERBUD_PEPPER is not set (built-in default pepper in use). Set a unique 32+ character value before creating users.");
else if (pepper.length < 32) problems.push("CHEERBUD_PEPPER must be at least 32 characters");

const port = Number(process.env.PORT || 3000);
if (!Number.isInteger(port) || port < 0 || port > 65535) problems.push(`PORT is invalid: ${process.env.PORT}`);

const storageDir = resolveStorageDir();
try {
  await fs.mkdir(storageDir, { recursive: true, mode: 0o700 });
  const probe = path.join(storageDir, `.preflight-${process.pid}`);
  await fs.writeFile(probe, "ok");
  await fs.unlink(probe);
} catch (error) {
  problems.push(`Storage dir ${storageDir} is not writable: ${error.message}`);
}

if (process.env.CHEERBUD_HOST && !["127.0.0.1", "localhost", "::1"].includes(process.env.CHEERBUD_HOST)) {
  warnings.push(`CHEERBUD_HOST=${process.env.CHEERBUD_HOST} exposes the app beyond this machine. Put it behind TLS and set CHEERBUD_ALLOWED_HOSTS.`);
}

for (const w of warnings) console.warn(`WARN  ${w}`);
for (const p of problems) console.error(`FAIL  ${p}`);
if (problems.length) process.exit(1);
console.log(`OK    preflight passed (storage: ${storageDir})`);
