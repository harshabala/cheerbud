# ADR 0002: Second-device onboarding and device-local PINs

Date: 2026-11-19. Status: accepted (coordinator decision settling cloud credential boundaries).

## Context

CheerBud uses two independent databases per ADR 0001: `identity.db` (users, PIN hashes, AI settings, integrations) and `records.db` (health data, observations, reports).
When iCloud sync is enabled, snapshots (`identity.json` and `records.json`) sync across devices via the user's iCloud drive.

In the initial implementation, `identity.json` serialized the `users` table including `pinHash`. Although PINs are hashed using bcrypt with a local pepper, storing PIN hashes in cloud-synced files creates risk:
1. Cloud exposure: Any compromise or unauthorized access to iCloud Drive exposes the bcrypt hash of the user's PIN.
2. Cross-device friction: A user may legitimately prefer or require different PINs on different devices (e.g., shared desktop vs. personal laptop), or biometric/device-specific unlock.
3. Second-device onboarding: When a second device discovers existing user profiles in a synced `identity.json`, it should not blindly trust cloud-transported authentication tokens or hashes.

## Decision

1. **Omit PIN hashes from `identity.json` and sync exports:**
   - The iCloud sync snapshot generator strips `pinHash` from `identity.json`.
   - `identity.json` holds: `id`, `name`, `isAdmin`, `createdAt`, `user_map`, and non-sensitive configuration.
   - Credentials (PIN hashes, session tokens, master peppers) remain strictly device-local in `identity.db`.

2. **Second-device onboarding flow:**
   - When CheerBud boots on a second device and detects user records from `identity.json` without corresponding local credentials in `identity.db`:
     - The profile is recognized and imported into local `identity.db` with `pinHash = NULL` (or pending activation).
     - The user interface prompts: "New device detected for {User}. Set a local PIN for this device."
     - The user establishes a local PIN, which is hashed with the device's local pepper and stored exclusively in local `identity.db`.
   - Once the local PIN is set, the user logs in normally.

3. **Security boundary guarantees:**
   - Health records (`records.db` / `records.json`) contain no user identities or credentials.
   - Cloud sync metadata (`identity.json`) contains user identifiers and mappings, but **zero PIN hashes, passwords, or pepper material**.
   - If an iCloud storage folder is intercepted or inspected, an attacker cannot perform offline PIN brute-forcing.

## Consequences

- First login on each new device requires explicit local PIN creation.
- A user can use different PINs on different devices without desynchronizing their health data.
- Cloud sync files remain completely free of authentication secrets.
