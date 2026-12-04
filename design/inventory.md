# CheerBud UI Inventory

Generated from `public/index.html`, `public/styles.css`, `public/app.js`, and `public/src/*.js`. Every row cites its source `file:line`.

## Screens (15)

| # | Screen Name | Description | Source |
|---|---|---|---|
| 1 | `Screen / Login PIN Lock` | Default lock screen with 6-dot PIN display, 12-key numpad, and footer links | `public/index.html:10-51`, `public/src/login.js:74-121` |
| 2 | `Screen / Login User Select` | Multi-user account picker shown when switching users on login | `public/index.html:19`, `public/src/login.js:128-159` |
| 3 | `Screen / Login Add User` | Inline add-family-member form on the login screen | `public/index.html:52-66`, `public/src/login.js:289-349` |
| 4 | `Screen / Onboarding` | First-run owner setup card (name, PIN, confirm PIN) | `public/index.html:70-97`, `public/src/onboarding.js:6-158` |
| 5 | `Screen / Main Health Dashboard` | Primary dashboard: header, What changed, Trend, 4 Metric Cards, 7-Day Activity, Integrations, Upload/Bulk Import, Recent Reports | `public/index.html:100-270`, `public/app.js:125-391` |
| 6 | `Screen / Dashboard Empty` | Empty state for new profile with no measurements, reports, or activity | `public/app.js:104-108`, `public/src/trends.js:80-83`, `public/src/reportsView.js:117-120` |
| 7 | `Screen / Account PINs Panel` | Admin panel listing users with role badges, delete actions, and add-user form | `public/index.html:133-154`, `public/src/header.js:194-258,362-455` |
| 8 | `Screen / Family Profiles Panel` | Panel for managing isolated family member profiles without separate PINs | `public/index.html:156-177`, `public/app.js:559-646` |
| 9 | `Screen / AI Insights Panel` | Panel with Empty, Loading (spinner), and Result states for AI health insights | `public/index.html:272-295`, `public/src/insights.js:1-111` |
| 10 | `Screen / My Profile Modal` | Dialog to view account metadata and edit display name | `public/src/header.js:261-359` |
| 11 | `Screen / Change PIN Modal` | Dialog with Current PIN and New PIN fields | `public/src/header.js:457-515` |
| 12 | `Screen / AI Settings Modal` | Dialog with privacy notice, Enable AI toggle, provider select, API key, auto-generate toggle | `public/src/header.js:517-619` |
| 13 | `Screen / Cloud Backup Modal` | Dialog showing iCloud Drive availability, sync toggle, Sync Now button, and info box | `public/src/header.js:621-712` |
| 14 | `Screen / Destructive Confirm Modal` | Confirmation dialog with warning icon, message, Cancel and Delete buttons | `public/src/header.js:100-144` |
| 15 | `Screen / Header Menu & Toast` | Open header dropdown menu and live status toast overlay | `public/index.html:109-130,298`, `public/app.js:87-96` |

## Components (18 components, 54 variants/states)

| # | Component | Variants & States | Count | Source |
|---|---|---|---|---|
| 1 | `Button` | `Variant=Primary, State=Default`, `Variant=Primary, State=Hover`, `Variant=Primary, State=Disabled`, `Variant=Primary, State=Loading`, `Variant=Secondary, State=Default`, `Variant=Danger, State=Default`, `Variant=Link, State=Default` | 7 | `public/styles.css:297-345,889-915,1188-1203` |
| 2 | `PIN Pad Key` | `Variant=Digit, State=Default`, `Variant=Digit, State=Hover`, `Variant=Digit, State=Pressed`, `Variant=Clear, State=Default`, `Variant=Backspace, State=Default` | 5 | `public/index.html:30-43`, `public/styles.css:836-880` |
| 3 | `PIN Dot` | `State=Empty`, `State=Filled`, `State=Error` | 3 | `public/index.html:22-29`, `public/styles.css:792-827` |
| 4 | `Text Input` | `Variant=Text, State=Default`, `Variant=Text, State=Focus`, `Variant=Password, State=Filled`, `Variant=Textarea, State=Default` | 4 | `public/index.html:57,81,216,247`, `public/styles.css:244-295` |
| 5 | `Select Dropdown` | `Variant=Profile Switcher, State=Default`, `Variant=Measure Picker, State=Default`, `Variant=Form Select, State=Default` | 3 | `public/index.html:106,191`, `public/src/header.js:546` |
| 6 | `Toggle Switch` | `State=Off`, `State=On`, `State=Disabled` | 3 | `public/src/header.js:538-541,648-651`, `public/styles.css:1300-1339` |
| 7 | `Status Badge` | `Variant=In Range`, `Variant=High`, `Variant=Low`, `Variant=Recorded`, `Variant=Role` | 5 | `public/src/reportsView.js:29-39,101`, `public/styles.css:443-468,1172` |
| 8 | `Metric Card` | `State=Populated`, `State=Empty` | 2 | `public/app.js:154-173`, `public/styles.css:140-180` |
| 9 | `Change Item Row` | `State=Default`, `State=Out of Range` | 2 | `public/src/trends.js:88-95`, `public/styles.css:1420-1470` |
| 10 | `Trend Chart` | `State=With Range & Events`, `State=Empty` | 2 | `public/src/charts.js:131-180`, `public/src/trends.js:114` |
| 11 | `Activity Bar Chart` | `State=Populated`, `State=Empty` | 2 | `public/app.js:186-210`, `public/styles.css:350-405` |
| 12 | `Provenance Table` | `Variant=Lab Readings`, `Variant=Trend Provenance` | 2 | `public/src/reportsView.js:72-111`, `public/src/trends.js:120-138` |
| 13 | `Report List Item` | `State=Collapsed`, `State=Expanded`, `State=Empty` | 3 | `public/src/reportsView.js:122-192`, `public/styles.css:415-442` |
| 14 | `Timeline Event Row` | `Category=Medication`, `Category=Supplement`, `Category=Life Event` | 3 | `public/src/trends.js:149-165` |
| 15 | `Header Bar` | `State=Closed`, `State=Menu Open` | 2 | `public/index.html:101-131`, `public/styles.css:971-1118` |
| 16 | `Banner Notice` | `Variant=Synthetic Demo`, `Variant=Error`, `Variant=Privacy Info`, `Variant=Warning` | 4 | `public/index.html:17`, `public/src/trends.js:79`, `public/src/header.js:527,639` |
| 17 | `Toast Notification` | `Variant=Success`, `Variant=Error` | 2 | `public/index.html:298`, `public/app.js:87-96`, `public/styles.css:470-528` |
| 18 | `Modal Dialog Card` | `Variant=Form Modal`, `Variant=Destructive Confirm` | 2 | `public/src/header.js:107,268,464,524,635`, `public/styles.css:1341-1386` |

*(Total variants/states across 18 component sets = 56)*

## Flows (8)

| # | Flow Name | Screen Sequence | Source |
|---|---|---|---|
| 1 | First-run Onboarding | `Screen / Onboarding` → `Screen / Main Health Dashboard` | `public/src/onboarding.js:51-140` |
| 2 | Returning User PIN Login | `Screen / Login PIN Lock` → `Screen / Main Health Dashboard` | `public/src/login.js:74-121` |
| 3 | Switch & Add User on Login | `Screen / Login PIN Lock` → `Screen / Login User Select` → `Screen / Login Add User` → `Screen / Login PIN Lock` | `public/src/login.js:128-349` |
| 4 | Inspect What Changed & Measure Trend | `Screen / Dashboard Empty` → `Screen / Main Health Dashboard` | `public/src/trends.js:209-251` |
| 5 | Upload or Bulk Import Lab Report | `Screen / Main Health Dashboard` → `Screen / Header Menu & Toast` → `Screen / Main Health Dashboard` | `public/app.js:445-530` |
| 6 | Manage Family Profiles | `Screen / Main Health Dashboard` → `Screen / Header Menu & Toast` → `Screen / Family Profiles Panel` → `Screen / Main Health Dashboard` | `public/app.js:559-646` |
| 7 | Configure & Generate AI Insights | `Screen / Main Health Dashboard` → `Screen / AI Settings Modal` → `Screen / AI Insights Panel` | `public/src/header.js:517-619`, `public/src/insights.js:1-111` |
| 8 | Account Settings, Profile & Delete Confirm | `Screen / Main Health Dashboard` → `Screen / My Profile Modal` → `Screen / Change PIN Modal` → `Screen / Cloud Backup Modal` → `Screen / Account PINs Panel` → `Screen / Destructive Confirm Modal` | `public/src/header.js:100-712` |

## Modes & Breakpoints (3)

| # | Mode / Breakpoint | Details | Source |
|---|---|---|---|
| 1 | Light Theme (`:root`) | Warm paper `#F5F1EA` background, `#FFFFFF` elevated panels, `#2D5A47` primary forest green, `#C67B4E` terracotta accent | `public/styles.css:15-46` |
| 2 | Reduced Motion (`prefers-reduced-motion: reduce`) | Disables/shortens animations and transitions (`0.01ms`) | `public/styles.css:1507-1522` |
| 3 | Responsive Breakpoints (`<= 960px`, `<= 600px`) | 4-col metric cards collapse to 2-col at `960px` and 1-col at `600px`; two-column panel stacks vertically | `public/styles.css:564-588` |

---
**Summary:** 15 screens, 18 components, 56 variants/states, 8 flows
