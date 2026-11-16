# ADR 0001: separate identity and health-records databases

Date: 2026-11-16. Status: accepted (owner direction relayed by the coordinator, 2026-11-16).

## Context

Everything lived in one JSON file (`app-state.json`): users, PIN hashes, AI keys, reports and
integrations. A second SQLite file (`cheerbud.db`) was added for the measurement time series.
The owner syncs data through several services and wants each kind of data to travel, be backed
up and be restored on its own. Credentials should not ride along with health records.

## Decision

Two SQLite files (`node:sqlite`, WAL) in the storage directory, joined only by an opaque id.

| File | Holds | Never holds |
|---|---|---|
| `identity.db` | users (name, PIN hash, admin flag, lockout counters), AI settings, integration settings (tokens, bridge URL, keys), `user_map`, store metadata | any health value |
| `records.db` | `subjects`, report metadata, integration data (totals, trends), observations, provenance, legacy records | names, PIN hashes, tokens, keys |

- **The join.** `identity.db.user_map(user_id, subject_id)`. `subject_id` is a random UUID made
  when the user is created and never derived from a name, PIN or user id. Every row in
  `records.db` is keyed by `subject_id` only. The records file does not contain user ids.
- **Fail safe.** Records whose `subject_id` has no mapping in the current identity file are
  *orphans*. They are not returned to any user, not deleted, and are reported (startup log and
  `GET /api/storage/status`, which lists subject ids and counts only).
- **Independent sync and restore.** iCloud sync now moves two snapshot files, `identity.json` and
  `records.json`, each with its own timestamp and conflict copy. SQLite files themselves are never
  placed in a synced folder. Export and import use one bundle holding both snapshots.
- **Writes.** Each file uses WAL, a busy timeout and `BEGIN IMMEDIATE`. A user create or delete
  touches both files; the order is chosen so a crash leaves at most an orphan subject (harmless),
  never a user without a subject.
- **Unchanged.** PIN hashing, the pepper, session handling and rate limiting.

## Migration

`migrateLegacyStorage` runs at startup when `identity.db` has no users and no completed
migration marker. It reads `app-state.json` (v2) and the earlier `cheerbud.db` if present,
copies each to `backups/pre-split/<name>.<sha256-prefix>` (exclusive create, content hash
verified), writes the two new files, and records a marker last. Re-running is a no-op; a run cut
short is completed by the next run because every insert is keyed and ignores duplicates. The
original files are never modified or deleted. Old `cheerbud.db` rows that cannot be regenerated
from the JSON (for example manual or synthetic rows) are copied with their ids.

## Consequences

- Moving data between machines needs both snapshots to be useful; either alone is safe.
- A records file restored beside a different identity file shows nothing until it is mapped.
  Re-linking an orphan subject to a user is deliberately not automatic.
- Identity snapshots still contain PIN hashes and AI keys, as `app-state.json` did. That is a
  pre-existing property of cloud backup, now isolated to one file.
- Cross-file operations are not atomic; see Writes.
