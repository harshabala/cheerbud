// Small, dependency-free input validators. Each returns { ok: true, value } or { ok: false, error }.

export const LIMITS = {
  nameMax: 50,
  notesMax: 2000,
  apiKeyMax: 512,
  maxUsers: 6,
  maxReportsPerUser: 5000
};

export function stripControl(input) {
  let out = "";
  for (const ch of String(input)) {
    const c = ch.codePointAt(0);
    if (c >= 32 && c !== 127) out += ch;
  }
  return out;
}

const hasControl = (v) => stripControl(v) !== v;

const ok = (value) => ({ ok: true, value });
const fail = (error) => ({ ok: false, error });

export function validateName(input) {
  if (typeof input !== "string") return fail("name must be a string");
  // Strip control characters, collapse whitespace.
  const name = stripControl(input).replace(/\s+/g, " ").trim();
  if (!name) return fail("name must not be empty");
  if (name.length > LIMITS.nameMax) return fail(`name must be at most ${LIMITS.nameMax} characters`);
  return ok(name);
}

export function validatePinFormat(input) {
  if (typeof input !== "string" || !/^\d{4,6}$/.test(input)) return fail("PIN must be 4-6 digits");
  return ok(input);
}

export function validateNotes(input) {
  if (typeof input !== "string") return fail("notes must be a string");
  const notes = input.trim();
  if (!notes) return fail("notes required");
  if (notes.length > LIMITS.notesMax) return fail(`notes must be at most ${LIMITS.notesMax} characters`);
  return ok(notes);
}

export function validateApiSecret(input, label = "value") {
  if (typeof input !== "string") return fail(`${label} must be a string`);
  const v = input.trim();
  if (!v || v.length > LIMITS.apiKeyMax || /\s/.test(v) || hasControl(v)) return fail(`${label} is invalid`);
  return ok(v);
}

export function validateHttpUrl(input) {
  if (typeof input !== "string") return fail("bridgeUrl must be a string");
  let url;
  try {
    url = new URL(input.trim());
  } catch {
    return fail("bridgeUrl must be a valid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return fail("bridgeUrl must use http or https");
  if (url.username || url.password) return fail("bridgeUrl must not contain credentials");
  return ok(url.toString());
}

export function validateEnum(input, allowed, label) {
  if (typeof input !== "string" || !allowed.includes(input)) {
    return fail(`${label} must be one of: ${allowed.join(", ")}`);
  }
  return ok(input);
}

export function validateId(input) {
  if (typeof input !== "string" || !/^[A-Za-z0-9-]{1,64}$/.test(input)) return fail("invalid id");
  return ok(input);
}

// Deep structural validation of an imported/pulled state document (v2).
export function validateStateDocument(state) {
  if (!state || typeof state !== "object" || Array.isArray(state)) return fail("state must be an object");
  if (state.version !== 2) return fail("unsupported state version");
  if (!state.metadata || typeof state.metadata !== "object") return fail("metadata missing");
  for (const key of ["users", "userData"]) {
    if (!state[key] || typeof state[key] !== "object" || Array.isArray(state[key])) return fail(`${key} must be an object`);
  }
  const ids = Object.keys(state.users);
  if (ids.length === 0) return fail("state must contain at least one user");
  if (ids.length > LIMITS.maxUsers) return fail(`at most ${LIMITS.maxUsers} users allowed`);
  let admins = 0;
  for (const id of ids) {
    const user = state.users[id];
    if (!/^[A-Za-z0-9-]{1,64}$/.test(id)) return fail("invalid user id");
    if (!user || typeof user !== "object" || user.id !== id) return fail("user id mismatch");
    if (typeof user.name !== "string" || !user.name) return fail("user name missing");
    if (typeof user.pinHash !== "string" || !user.pinHash.startsWith("$2")) return fail("Imported users must include pinHash values");
    if (user.isAdmin) admins += 1;
    const data = state.userData[id];
    if (!data || typeof data !== "object" || !Array.isArray(data.reports)) return fail("userData missing reports");
    if (data.reports.length > LIMITS.maxReportsPerUser) return fail("too many reports");
    for (const report of data.reports) {
      if (!report || typeof report !== "object" || typeof report.id !== "string") return fail("invalid report");
      if (report.storedName !== undefined && !/^[A-Za-z0-9-]+\.[a-z0-9]{1,5}$/i.test(String(report.storedName))) {
        return fail("invalid report file name");
      }
    }
    if (!data.integrations || typeof data.integrations !== "object") return fail("userData missing integrations");
  }
  if (admins === 0) return fail("state must contain an admin user");
  for (const id of Object.keys(state.userData)) {
    if (!state.users[id]) return fail("userData references unknown user");
  }
  return ok(state);
}
