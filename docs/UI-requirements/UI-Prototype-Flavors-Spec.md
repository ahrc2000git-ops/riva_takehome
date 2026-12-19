# UI Prototype Explorations — Four Industry Flavors (v4–v7)

## Goal
Build **4 standalone, interactive HTML/CSS/JS prototype files** under `docs/UI-requirements/` demonstrating how the **exact same Riva Booking backend** (exclusive 15-minute UTC resource locking, up to 14-day multi-day & midnight-crossing bookings, 90-day future horizon, active/past queries, and two-tier full vs. single-day cancellation) can power **4 genuinely different industry UX paradigms** so the user can compare them in a browser and pick 1 winning UX direction for the upcoming Angular application.

## Strict Scope & Constraints
1. **Create ONLY these 4 new files** (do NOT modify or overwrite `v1-*`, `v2-*`, `v3-*`, any C# backend code, any tests, or any other repo docs):
   - `docs/UI-requirements/v4-multi-room-timeline-drawer.html`
   - `docs/UI-requirements/v5-boutique-stay-finder.html`
   - `docs/UI-requirements/v6-quick-slot-table-booking.html`
   - `docs/UI-requirements/v7-fleet-charter-rental.html`
2. **Self-contained single-file prototypes:** Each HTML file must work offline when opened directly via `file://` in a browser (inline `<style>` and `<script>`, zero external CDN fonts/scripts/images, zero broken image URLs — use clean CSS shapes/SVG icons).
3. **Modern Web Standards (`modern-web-guidance`):**
   - Use native `<dialog>` with `showModal()` for any confirmation/cancellation modal (with `closedby="any"` plus a `pointerdown`/`pointerup` outside-click fallback for browsers without `closedBy`, `overscroll-behavior: contain`, and NO redundant `role="dialog"` or `aria-modal="true"`).
   - Use semantic HTML (`<header>`, `<main>`, `<nav>`, `<section>`, `<form>`, `<button type="button|submit">`).
   - **No inline event handlers** (`onclick="..."`, `onchange="..."`, etc.); wire all behavior with `addEventListener`.
   - Maintain crisp keyboard focus indicators (`:focus-visible`), accessible contrast, and responsive layout on desktop (`1280px–1440px`) and smaller screens.

## Shared Mock Backend Data & Rules (Consistent Across All 4 Files)
Every prototype must simulate the exact Riva Booking API rules in memory so all 4 can be fairly compared:
- **Simulated UTC Now:** `2026-12-17T14:30:00Z` (displayed clearly as a UTC clock pill in the header).
- **15 Users (Active User Switcher in header, no login):** `Alice`, `Bob`, `Charlie`, `David`, `Emma`, `Frank`, `Grace`, `Henry`, `Isabella`, `Jack`, `Katherine`, `Liam`, `Mia`, `Noah`, `Olivia` (default `Alice`).
- **15 Resources (preserving real backend `roomName` values):** `Iron Man`, `Batman`, `Wonder Woman`, `Spider-Man`, `Captain America`, `Black Widow`, `Thor`, `Hulk`, `Black Panther`, `Doctor Strange`, `Scarlet Witch`, `Captain Marvel`, `Ant-Man`, `Wasp`, `Hawkeye`. Each flavor may present an industry-appropriate display label (e.g., *The Batman Suite*, *Batman Booth*, *Unit: Batman*), while showing a subtle badge with the exact backend resource name (`room: Batman`).
- **Pre-Seeded Realistic Bookings (covering Past, InProgress, Upcoming, Multi-Day, Midnight-Crossing, and the user's sketch slot):**
  1. `Iron Man` — `Alice` — `2026-12-15T10:00:00Z` → `2026-12-15T12:00:00Z` (`Past`, single-day)
  2. `Iron Man` — `Alice` — `2026-12-17T16:00:00Z` → `2026-12-17T17:30:00Z` (`Upcoming`, today)
  3. `Iron Man` — `Frank` — `2026-12-17T19:00:00Z` → `2026-12-17T20:30:00Z` (`Upcoming`, today)
  4. `Batman` — `Bob` — `2026-12-18T01:30:00Z` → `2026-12-18T02:30:00Z` (`Upcoming`, user sketch example)
  5. `Batman` — `Charlie` — `2026-12-17T18:00:00Z` → `2026-12-17T20:00:00Z` (`Upcoming`, today evening)
  6. `Wonder Woman` — `David` — `2026-12-16T10:00:00Z` → `2026-12-19T14:00:00Z` (`InProgress`, 4 daily slots: Dec 16 `Past`, Dec 17 `InProgress`, Dec 18 `Upcoming`, Dec 19 `Upcoming`)
  7. `Spider-Man` — `Grace` — `2026-12-29T23:00:00Z` → `2026-12-30T01:30:00Z` (`Upcoming`, midnight-crossing across 2 daily slots)
  8. `Thor` — `Emma` — `2026-12-17T13:00:00Z` → `2026-12-17T15:30:00Z` (`InProgress`, active right now)
  9. `Black Panther` — `Alice` — `2026-12-20T15:00:00Z` → `2026-12-22T11:00:00Z` (`Upcoming`, 3-day multi-day booking for testing single-day vs. full cancellation)
- **Domain Validation Rules (enforced client-side on every booking creation):**
  - 15-minute UTC granularity (`:00`, `:15`, `:30`, `:45`), minimum duration 15 minutes, maximum duration 14 days.
  - Cannot book in the past (`startUtc >= simulatedNow`) and cannot book beyond 90 days in the future (`endUtc <= simulatedNow + 90 days`).
  - Overlap check against active (non-cancelled) bookings for the same resource: if overlapping, show a clear **`409 Conflict` banner** listing the exact conflicting UTC window(s) and block creation.
  - Creating a multi-day booking automatically generates daily UTC slots (splitting at `00:00:00Z` midnight boundaries) just like the real backend.
- **Two-Tier Cancellation Rules:**
  - Single-day `Upcoming` booking → **Cancel Booking**.
  - Multi-day `Upcoming` booking → choice between **Cancel Only Selected Day** (removes just that daily slot) and **Cancel Entire Booking**.
  - Multi-day `InProgress` booking (e.g., `Wonder Woman` Dec 16–19) → **full cancellation is locked/disabled with explanation**, while unstarted future days (Dec 18, Dec 19) CAN still be individually cancelled.
  - `Past` bookings are read-only (no cancel button).

---

## Flavor Specifications (Each Must Have a Genuinely Distinct Layout & Interaction Model)

### 1. `v4-multi-room-timeline-drawer.html` — Resource / Meeting Rooms (Multi-Room Shared Horizontal Slider + Live Side Drawer)
- **Visual Direction:** Crisp enterprise SaaS workspace (slate/cobalt accents, high scannability, zero clutter).
- **Top Bar:** Brand title (`Riva Workspace — Resource Timeline`), Active User selector, UTC clock pill, and **2 primary tabs**:
  - `Timeline Board`
  - `Bookings (Active / Past / My Bookings)`
- **Timeline Board Layout:**
  - **No left sidebar calendar and no single-room dropdown.** Full screen width goes to the resource timeline.
  - **Date Navigation Strip:** Compact 7-day horizontal date pill bar (`‹ Dec 16 | Dec 17 (Today) | Dec 18 | Dec 19 | ... ›`) + native date jump input + quick room name search filter + zoom toggle (`30m Slider` vs `Fit 24h`).
  - **Synchronized Multi-Room Horizontal Grid:** Sticky left column listing all 15 rooms as slim single-line rows (~44px tall each) aligned with **one shared 24-hour UTC horizontal ruler** (`00:00`, `00:30`, `01:00`, `01:30`, ...) across the top and **one synchronized horizontal `<------>` slider scrubber + `‹`/`›` pan buttons** underneath (scrolling horizontally pans the ruler and all 15 room tracks together).
  - **Direct Manipulation on Any Room Row:**
    - Solid color-coded `Booked` blocks (`Upcoming`, `In Progress`, `Past`) sit directly on each room's track; clicking an upcoming/cancellable block opens the Cancel `<dialog>`.
    - Clicking **or click-and-dragging** across open space in *any* room row selects a 15-min snapped UTC window (clamped against existing blocks) and opens a **non-blocking right-hand Slide-Over Booking Drawer** while keeping the timeline visible on the left.
    - **Live Ghost Preview:** Editing the room, start/end date, or start/end time inside the open side drawer immediately moves a live ghost highlight directly on that room's timeline track (**green** when available, **red** when overlapping a booked slot).
- **Bookings Tab:** Filter pills (`Active`, `Past`, `My Bookings`), showing bookings with daily slot chips and direct cancel triggers (using the same two-tier Cancel `<dialog>`).

### 2. `v5-boutique-stay-finder.html` — Airbnb / Boutique Hotel (Date-Range Stay Finder)
- **Visual Direction:** Warm hospitality / boutique hotel aesthetic (ivory/sand surfaces, terracotta/deep-forest accents, generous card spacing, stylized SVG/CSS room header artwork).
- **Top Bar:** Brand title (`Riva Stays — Boutique Suites`), Active User selector, UTC clock pill, and **2 views**: `Find a Stay` and `My Stays (Active / Past)`.
- **Time-First Search Bar (Hero Strip):**
  - Check-in Date & Time (UTC, default `2026-12-18` `15:00`) → Check-out Date & Time (UTC, default `2026-12-19` `11:00`) + computed stay duration summary (e.g., `1 night · 20h`).
  - One-click stay presets: `Tonight (1 Night)`, `Weekend (2 Nights)`, `Day-Use (4h Today)`, `Custom 15m UTC`.
  - Live availability count badge (e.g., `13 of 15 Suites Available`).
- **Results Grid (Two Clear Sections):**
  - **Available for Your Dates:** Responsive 3-column grid of boutique suite cards (*The Iron Man Loft*, *The Batman Penthouse*, etc., with subtle `room: Iron Man` API badge), showing a compact availability strip and a primary **"Reserve Suite"** button that opens a clean confirmation `<dialog>` (allowing final UTC time tweaks + showing `409 Conflict` if edited into a conflict).
  - **Unavailable for Selected Dates:** Dimmed section below showing each occupied suite, the exact conflicting UTC dates/times, and a **"Jump to Next Open Window"** button that updates the search bar to a conflict-free slot for that suite.
- **My Stays View:** Clean Active vs. Past stays list where multi-day stays expand to show each UTC day/night with individual **"Drop This Night"** (`Cancel Slot`) and **"Cancel Entire Stay"** buttons obeying the InProgress lock rule.

### 3. `v6-quick-slot-table-booking.html` — Restaurant Table Booking (OpenTable / Resy Quick-Slot Picker)
- **Visual Direction:** Warm modern bistro / dining reservation aesthetic (clean white & charcoal, burgundy/emerald slot pills, zero calendar grids or heavy tables).
- **Top Bar:** Brand title (`Riva Dining — Table & Booth Booking`), Active User selector, UTC clock pill, and **2 views**: `Find a Table` and `Bookings (Active / Past / My Bookings)`.
- **Time-First Dining Finder Bar:**
  - **Date** picker (default `2026-12-17`) + **Target Time (UTC)** selector (15-min steps, default `19:00`) + **Duration chips** (`1h`, `1.5h`, `2h`, `3h`) + optional room/table search.
- **Table & Booth List with Clickable Open Time Pills:**
  - Each of the 15 dining tables/booths (e.g., *Iron Man Chef's Table*, *Batman Corner Booth*, with subtle `room: ...` badge) renders as a sleek horizontal row displaying **5–7 nearby 30-min/15-min candidate start-time pills** centered around the target time (e.g., `18:00`, `18:30`, `19:00`, `19:30`, `20:00`).
  - Pills are dynamically calculated against real active bookings: **open slots** are bright clickable buttons; **occupied or past slots** are muted/struck-through with tooltip explaining why; tables with zero open slots around the target time show a **"Next Free Slot"** quick button.
  - Clicking any open time pill opens a fast **1-step confirmation `<dialog>`** pre-filled with that table, exact start/end UTC window, and active user (also includes a "Test Conflict" or manual time override to demonstrate `409 Conflict` handling).
- **Bookings View:** Filterable Active / Past / My Bookings list with two-tier Cancel `<dialog>`.

### 4. `v7-fleet-charter-rental.html` — Private Fleet / Vehicle & Charter Dispatch (Exclusive Asset Rental)
- **Visual Direction:** Sleek aviation/mobility operations aesthetic (crisp light-neutral panels with navy & teal status indicators, monospace UTC timestamps, clear telemetry feel). Includes a subtle info callout noting why **exclusive fleet/charter rental** is the travel-industry match for the backend's GiST exclusive time-window locking (unlike shared-seat commercial flights).
- **Top Bar:** Brand title (`Riva Fleet — Exclusive Asset Dispatch`), Active User selector, UTC clock pill, and **2 views**: `Dispatch Console` and `Active & Past Dispatches`.
- **Pickup → Return Dispatch Bar:**
  - **Pickup Date & Time (UTC)** → **Return Date & Time (UTC)** with live duration calculation (validating 15m–14d and 90-day horizon).
  - Quick dispatch presets: `2h Express`, `Full Day (08:00–18:00)`, `Overnight (Midnight Crossing)`, `3-Day Charter`.
- **Master-Detail Split View:**
  - **Left Column (Fleet Unit List):** All 15 units (`Unit: Iron Man`, `Unit: Batman`, etc. with `room: ...` badge) grouped/sorted into **Ready for Dispatch** vs. **On Charter / Conflict**, each showing a compact 24h utilization mini-bar and status pill (`Available`, `In Progress`, `Conflict`).
  - **Right Column (Sticky Dispatch Inspector Panel):** Clicking any fleet unit inspects it live — showing its current/upcoming bookings for the selected window, a visual day/multi-day schedule strip, inline validation/`409 Conflict` feedback, and a direct **"Confirm Dispatch"** button (no blocking modal needed for creation!).
- **Active & Past Dispatches View:** Filterable Active / Past / My Dispatches table/cards with two-tier Cancel `<dialog>` (supporting single-day cancellation on multi-day charters and enforcing InProgress full-cancel lock).

## Verification / Acceptance Criteria
1. All 4 files exist at the exact paths under `docs/UI-requirements/` and `v1`, `v2`, `v3` remain completely untouched.
2. No C#, test, or unrelated project files are modified.
3. Each HTML file has valid HTML structure, zero JavaScript syntax errors (verified via Node/JS parsing of inline `<script>` blocks), zero inline `onclick`/`onchange` attributes, zero external network dependencies, and properly uses native `<dialog>` with `closedby="any"` + fallback.
4. Each prototype genuinely implements its distinct UX paradigm (Multi-Room Horizontal Slider + Live Side Drawer; Boutique Date-Range Card Finder; Restaurant Quick-Slot Time Pills; Fleet Master-Detail Dispatch Console), shares the 15 rooms / 15 users / seeded bookings, enforces 15m–14d + 90-day + `409 Conflict` validation, and supports two-tier single-day vs. full cancellation (with `InProgress` lock).
