# CheerBud Multi-User Architecture Design

**Date:** 2026-03-30
**Status:** Approved for Implementation

---

## 1. Threat Model & Security Posture

### Intended Use
- Single or few **trusted family users** on one or more Macs.
- PIN is for **casual protection** on a shared home device.
- NOT banking-grade security. Does not protect against a tech-savvy attacker with disk access or root-level access.

### Explicit Limits
- If an attacker can read `app-state.json`, they can recover all data (including PIN hashes).
- Cloud sync (iCloud Drive / Google Drive) means health data exists outside the local device — treat accordingly.
- The pepper helps but is not a substitute for proper encryption at rest.

### Security Decisions Driven by This Model
- bcrypt + pepper for PIN storage (defense against casual theft of the JSON file)
- Session timeout to limit exposure from unattended sessions
- Rate limiting on login to slow brute-force attempts
- No cross-user data access (strict isolation)
- Logging for audit trail without sensitive payloads
- Last-write-wins sync is acceptable because conflicts between family members on same device are low-stakes

---

## 2. Session Model & Authentication

### Session Lifecycle
- On successful PIN login: generate 256-bit cryptographically random `sessionId`
- Store in-memory: `sessionId -> { userId, createdAt, lastSeenAt }`
- Every protected endpoint requires `x-session-id` header
- Session lookup: if not found or expired → 401

### Timeouts
- **Idle timeout:** 30 minutes of inactivity → session invalidated
- **Max session lifetime:** 8 hours → forced re-login regardless of activity
- `lastSeenAt` updated on every authenticated request

### Middleware Behavior
1. Extract `x-session-id` from request headers
2. Look up session in in-memory store
3. Check idle timeout (now - lastSeenAt > 30 min)
4. Check max lifetime (now - createdAt > 8 hours)
5. If invalid → 401 with `{ error: "Session expired" }`
6. If valid → attach `session.userId` to request, update `lastSeenAt`

---

## 3. Roles & Permissions

### User Model
```javascript
{
  id: "uuid",
  name: "Display Name",
  pinHash: "$2b$12$...",      // bcrypt(pin + PEPPER)
  isAdmin: boolean,             // true only for first user
  createdAt: "ISO8601",
  failedAttempts: 0,           // reset on successful login
  lockedUntil: null | "ISO8601"  // lockout timestamp
}
```

### Role Rules
- **First user created** → `isAdmin: true`
- Admin can: list users, create users, delete users, change any user's name/PIN
- Non-admin can: view/update only their own name and PIN
- Max 6 users total

### Authorization Matrix
| Action | Admin | Non-Admin |
|--------|-------|-----------|
| List all users (names) | ✅ | ✅ (for login screen) |
| Create new user | ✅ | ❌ |
| Delete any user | ✅ | ❌ |
| Update any user's name/PIN | ✅ | ❌ |
| Update own name | ✅ | ✅ |
| Update own PIN | ✅ | ✅ (requires current PIN) |
| Export all data | ✅ | ❌ |
| Import all data | ✅ | ❌ |

---

## 4. PIN Security

### Storage
- Server has a `PEPPER` env var (32+ char random string, never stored in JSON)
- Stored hash: `bcrypt(pin + PEPPER, cost=12)`
- Pepper means stolen JSON alone cannot crack PINs without also stealing PEPPER

### Failed Attempt Tracking (per user)
- `failedAttempts`: integer, reset to 0 on successful login
- `lockedUntil`: ISO timestamp, set when `failedAttempts >= 5`
- Lockout duration: 30 seconds
- On every failed attempt → increment `failedAttempts`
- On successful login → reset `failedAttempts`, clear `lockedUntil`

### Lockout Check
- Before PIN verification, check if `lockedUntil` is in the future
- If locked → return neutral message: "Account temporarily locked"

### PIN Change Flow
1. Verify current PIN (subject to lockout rules)
2. Validate new PIN (4-6 digits)
3. Hash new PIN and save
4. Invalidate all active sessions for that user (force re-login)

### Error Messages (no user enumeration)
- "Invalid PIN" — never say "user not found" or "incorrect PIN for user X"
- "Account temporarily locked" — neutral, doesn't reveal if user exists

---

## 5. Data Model (v2 Schema)

### File: `storage/app-state.json`
```json
{
  "version": 2,
  "metadata": {
    "createdAt": "ISO8601",
    "lastUpdatedAt": "ISO8601",
    "deviceId": "uuid"
  },
  "users": {
    "<userId>": {
      "id": "uuid",
      "name": "Display Name",
      "pinHash": "$2b$12$...",
      "isAdmin": false,
      "createdAt": "ISO8601",
      "failedAttempts": 0,
      "lockedUntil": null
    }
  },
  "userData": {
    "<userId>": {
      "reports": [],
      "integrations": {
        "googleFit": { "connected": false, "lastSync": null, "data": {}, "settings": {} },
        "appleHealth": { "connected": false, "lastSync": null, "data": {}, "settings": {} }
      }
    }
  }
}
```

### v1 → v2 Migration
- On first startup with v2 schema:
  1. Create backup: `app-state.v1.backup.<timestamp>.json`
  2. Create default user with name from onboarding, admin=true
  3. Migrate existing `reports` and `integrations` into that user's `userData`
  4. Write new v2 state atomically
- Idempotent: if `version === 2`, skip migration
- Rollback: if migration fails, restore from v1 backup

---

## 6. Storage, Atomicity & Safety

### Directory Structure
```
storage/
├── app-state.json
├── app-state.lock
├── backups/
│   ├── app-state.2026-03-30T12-00-00.001.json
│   └── ...
└── uploads/
    ├── <userId1>/
    └── <userId2>/
```

### Write Process (Atomic)
1. Acquire file lock (exclusive)
2. Create backup (copy current state)
3. Prune backups to last 5
4. Write new state to `app-state.tmp.json`
5. `fsync` on temp file
6. Rename temp → `app-state.json`
7. Release lock

### Startup Recovery
1. Try to read and parse `app-state.json`
2. Validate: version is 2, `users` and `userData` are objects
3. If invalid: find most recent valid backup, attempt restore
4. If no backup: create fresh v2 state with no users (triggers onboarding)
5. Log recovery action

---

## 7. Data Isolation

### Invariant: No Cross-User Reads
- Every data operation reads exclusively from `state.userData[session.userId]`
- User management reads from `state.users` (admin only)

### User Deletion Flow
1. Verify caller is admin
2. Verify target user exists
3. Invalidate all active sessions for that userId
4. Remove entry from `state.users[userId]`
5. Remove entry from `state.userData[userId]`
6. Recursively delete `uploads/<userId>/`
7. Save state atomically

---

## 8. API Endpoints

### Auth
| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST | `/api/auth/login` | None | Login with `{ userId, pin }` |
| POST | `/api/auth/logout` | Session | Logout current session |
| GET | `/api/auth/session` | Session | Get current session info |

### Users
| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/api/users` | Admin | List all users (names only) |
| POST | `/api/users` | Admin | Create new user |
| GET | `/api/users/me` | Session | Get own profile |
| PATCH | `/api/users/me` | Session | Update own name/PIN |
| GET | `/api/users/:id` | Admin | Get user details |
| PATCH | `/api/users/:id` | Admin | Update any user's name/PIN |
| DELETE | `/api/users/:id` | Admin | Delete user |

### Health Data (Session Required, User-Scoped)
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/dashboard` | User-scoped dashboard |
| GET | `/api/reports` | User's reports |
| POST | `/api/reports/upload` | Upload report |
| DELETE | `/api/reports/:id` | Delete own report |
| PATCH | `/api/reports/:id` | Update report notes |
| POST | `/api/integrations/google-fit/sync` | User-scoped |
| POST | `/api/integrations/apple-health/sync` | User-scoped |

### Powerful Operations (Admin Only)
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/export` | Export all data as JSON |
| POST | `/api/import` | Import data from JSON |

---

## 9. Rate Limiting

- `/api/auth/login`: 10 attempts/min per IP
- `/api/users` POST: 5 attempts/min
- `/api/users/:id` PATCH/DELETE: 10 attempts/min
- All other endpoints: 100 attempts/min

Implementation: in-memory sliding window counter per key.

---

## 10. Logging

Logged to `storage/logs/app.log` (JSON lines):
- Failed login attempts (userId if known, IP, timestamp)
- Successful login (userId, timestamp)
- PIN changes (userId, timestamp, no PIN value)
- User creation/deletion (admin userId, target userId, timestamp)
- Export/import operations (admin userId, timestamp)
- Startup recovery events

---

## 11. Cloud Sync (Future)

### Design
- Store `app-state.json` in iCloud Drive or Google Drive app folder
- Sync trigger: on write + every 5 minutes if dirty flag set

### Conflict Resolution
- Last-write-wins based on `metadata.lastUpdatedAt`
- On conflict: copy overwritten file to `storage/sync-conflicts/`
- `deviceId` tag on each state to track provenance

### Assumptions
- Primary use case: one main Mac, occasional secondary device
- Not designed for real-time multi-user editing

---

## 12. LLM Integration (Future)

### Data Flow
1. Extract relevant data from user's `userData[userId]` (reports, trend, insights)
2. Optionally redact fields user flags as sensitive
3. Send to LLM API (OpenAI/Anthropic) if user enables feature
4. Store LLM summary in user's data store locally

### Privacy Controls
- Toggle: "Enable AI Insights" in user settings (default off)
- Clear disclosure: "Your data will be sent to [provider] for analysis"
- User can delete AI-generated summaries at any time
- API keys stored in env, not in app-state.json

### What Can Be Sent
- Report text extracted via OCR/PDF parsing
- Aggregated trend data (not raw personal details)
- Generated summaries (stored locally after generation)

### What Should Never Be Sent
- Raw uploaded files (PDFs/images)
- API keys or tokens
- Other users' data

---

## 13. Implementation Milestones

### Milestone 1: Foundation
- [ ] Refactor dataStore with v2 schema
- [ ] Add atomic writes with locking + backup
- [ ] Add startup validation + recovery
- [ ] Add v1 → v2 migration

### Milestone 2: User Management + Auth
- [ ] User CRUD with admin role
- [ ] PIN hashing with bcrypt + pepper
- [ ] Failed attempt tracking + lockout
- [ ] Session management (create, lookup, timeouts)
- [ ] Session middleware for all protected endpoints

### Milestone 3: Scoped Data Operations
- [ ] Refactor dashboard/reports/integrations to user scope
- [ ] Add report delete and edit endpoints
- [ ] Add user-scoped upload paths

### Milestone 4: Frontend + UX
- [ ] Login screen with PIN pad
- [ ] User switcher + profile dropdown
- [ ] Onboarding flow (first user = admin, PIN creation)
- [ ] Loading states + error handling
- [ ] "Manage Users" panel (admin only)

### Milestone 5: Export/Import + Security
- [ ] Export/Import endpoints (admin only)
- [ ] Rate limiting
- [ ] Audit logging

### Milestone 6: Cloud Sync (iCloud Drive)
- [ ] Detect iCloud Drive path
- [ ] File coordination for reads/writes
- [ ] Conflict detection + backup

### Milestone 7: LLM Integration
- [ ] Settings toggle for AI insights
- [ ] Integration with OpenAI/Anthropic API
- [ ] Summary generation + local storage
