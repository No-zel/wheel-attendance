# Wheel-attendance — Christmas Edition

A local-network event console built with React, TypeScript, Vite, Tailwind,
shadcn-style source components, Express, Knex, PostgreSQL and Socket.IO.

**Phases 1–4 are implemented.** Event/participant management, attendance, prize
management and the server-authoritative raffle engine work against PostgreSQL.
The Canvas wheel supports persisted spins, winner confirmation, audited redraws,
stock reservation and prize claims. The read-only projector includes Christmas
ornaments, particles, confetti, optional local sound, fullscreen and reconnect
recovery. See [ROADMAP.md](ROADMAP.md).

Existing installs: run `npm ci` and `npm run db:migrate`, then restart
`npm run dev`. Migration 002 adds management metadata; migration 003 adds raffle
snapshots, stock counters and history-protection triggers without resetting records.
Do not rerun the seed on an existing database.
Phase 4 requires no new database migration.

## Dance contest judging

Apply migrations through `021_audience_nominee_photos` with `npm run db:migrate` to
enable participant-based voting for the audience **Best Dancer** award.

In **Dance Judging**, search for an event participant, select their name, and
click **Add nominee**. Repeat for each nominee, then select **Open audience
voting**. Open **Voting display** at `/display/judging` to project the active
event's QR. The QR opens `/vote/:eventCode`, and the active ballot is also
available at `/vote`. Use the server's LAN address so phones can reach the page.

Employees type the start of their name, select it from the suggestions, and
choose a nominee. An active event participant can vote once, including before
check-in. The selected name must identify a single event participant. Names
alone do not verify who is submitting. Opening the ballot publishes the nominees'
names and copies of their available check-in pictures for the duration of voting.

**Close audience voting** permanently freezes its result. Complete and finalize
the judges' scorecards, then use **Tease Best Dancer** and **Reveal Best Dancer**
to announce the audience winner on the existing judging projector. Ties share
the award; an empty poll cannot be finalized. The reveal stays hidden until the
explicit reveal action. Selecting a judges' place or **Show full results** switches
the projector back to the judges' results without changing either award's history.

Run `npm run db:migrate` through migration 014, then open **Dance Judging** in the
admin workspace. Select an active event and create a contest with at least two
contestants, judge names and scoring criteria. Enter criteria as `name | weight`,
one per line; weights must total 100%. Setup is fixed after creation, with one
contest per event.

Generate a private QR invitation for each judge and share it with that judge.
Scanning opens `/judge` directly on their phone, without an administrator login.
Invitation secrets travel in URL fragments, are cleared from the address bar,
and are stored only as SHA-256 hashes. Generating another invitation revokes the
previous link and phone session while preserving submitted scorecards.

Open judging when ready. Judges use horizontal sliders to choose whole-number scores from 1 to 10 for each
criterion and review before submitting. Each submitted scorecard is final; retries
are safe and scores survive phone reloads. All judges must score every contestant
before **Close & calculate results** becomes available. Weighted totals are
averaged equally across judges for a total out of 10; exact ties share a rank (1, 1, 3).
Weights are hidden on the phone scorecard. Existing submitted scores are displayed
on the equivalent ten-point scale while their stored history remains unchanged.

After closing judging, choose **Tease 3rd place**, **Tease 2nd place**, or **Tease Champion**.
The projector shows “Congratulations to…” and waits indefinitely. Click the same
button, now labeled **Reveal**, to announce that place's winner and score. The
teaser persists across reloads and never includes winner names or scores in its
API response. Ties reveal together. **Show full results** displays the rankings.
**Winner display** opens the read-only projector at `/display/judging/:eventCode`,
which refreshes every second. Results remain hidden until explicitly revealed.

For phones, use the host's LAN address when opening the admin workspace and
generating invitations; `localhost` links work only on the host itself. Phones
must reach the same host on the network. Set `APP_ORIGIN` to the exact browser
origin used for the event and allow the application port through the firewall.

## Requirements

- Node.js 22.12+ (tested on Node 24), npm 11, PostgreSQL 17.
- Internet during dependency installation only; runtime fonts, scripts, icons and
  assets are served locally. No external API or CDN requests.
- A private LAN and a host that stays awake during the event.

## Quick start on Windows

Run from the repository root in PowerShell:

```powershell
npm ci
powershell -ExecutionPolicy Bypass -File scripts/dev-db.ps1 start
npm run db:migrate
npm run db:seed
npm run dev
```

The optional database helper uses PostgreSQL 17 binaries from
`C:\Program Files\PostgreSQL\17\bin` (override with `-PgBin`). It creates an
isolated cluster in `.local/postgres`, bound only to `127.0.0.1:55432`, and creates
development and test databases. It does not alter an existing PostgreSQL service.
It generates `.env` with random development passwords and a random session secret,
and preserves an existing `.env`. If that file points to another database, follow
manual setup instead. The generated `wheel` cluster owner is for local development;
use separate least-privileged accounts for production.

Open **http://localhost:5173**. Sign in using `SEED_ADMIN_EMAIL` and
`SEED_ADMIN_PASSWORD` from your local `.env`; staff use the `SEED_STAFF_*` values.
There are no fixed passwords in source control. Keep `.env` and `.local` private.
The seed creates 300 clearly fictional participants, six departments, one event,
216 sample attendance records, one station and 16 prize units in three categories.
It is development/test only and refuses a populated database without modifying it.
Run the seed once, not on every startup.

To stop the application, press Ctrl+C. To stop the isolated cluster:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/dev-db.ps1 stop
```

`scripts/dev-db.ps1 status` reports cluster status. Restarting does not reseed or
reset any data. Protect `.local/db-password.txt`; this file is used only by initdb.

## Manual database setup (Windows, Linux or macOS)

Create a dedicated PostgreSQL role and databases using your database administrator:

```sql
CREATE ROLE wheel LOGIN;
-- In psql, use \password wheel to set a unique password without shell history.
CREATE DATABASE wheel_attendance OWNER wheel;
CREATE DATABASE wheel_attendance_test OWNER wheel;
```

Copy `.env.example` to `.env`, enter your own connection URLs and generate a unique
session secret (`node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`).
Set unique seed passwords of at least 12 characters, then run:

```text
npm ci
npm run db:migrate
npm run db:seed
npm run dev
```

Migrations run explicitly, never silently on server startup. `npm run db:rollback`
reverses the last migration batch **and deletes its tables and records**. It is for
disposable development databases; back up before any operational migration.

## Environment variables

The server and database CLI read `.env` in the repository root. Environment
variables already set in the process take precedence. Frontend code receives no
database credentials or session secrets.

| Variable                                                                    | Purpose                                                                                                                                           |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                                                                  | `development`, `test` or `production`; default development. Production serves the compiled frontend.                                              |
| `HOST`                                                                      | API bind address; default `0.0.0.0`. Use `127.0.0.1` behind a local reverse proxy.                                                                |
| `PORT`                                                                      | API/production port; default `3000`. Vite's development proxy follows PORT from the root environment.                                             |
| `APP_ORIGIN`                                                                | Exact browser origin for CSRF and socket origin checks, e.g. `http://localhost:5173` in development or `http://192.168.1.100:3000` in production. |
| `DATABASE_URL`                                                              | PostgreSQL application connection URL; percent-encode special password characters.                                                                |
| `TEST_DATABASE_URL`                                                         | Dedicated test database URL; database name must end `_test`, and URL must differ from the application URL.                                        |
| `SESSION_SECRET`                                                            | Required random secret, at least 32 characters. Changing it invalidates sessions.                                                                 |
| `COOKIE_SECURE`                                                             | `true` on HTTPS; `false` for intentional HTTP LAN development. Default false; secure cookies require an HTTPS origin.                             |
| `TRUST_PROXY`                                                               | Default false. Set true only behind one controlled reverse proxy with no direct client access to Express.                                         |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`                                   | Explicit development seed administrator; password minimum 12 characters.                                                                          |
| `SEED_STAFF_EMAIL`, `SEED_STAFF_PASSWORD`                                   | Explicit development seed registration account; password minimum 12 characters.                                                                   |
| `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_NAME`, `BOOTSTRAP_ADMIN_PASSWORD` | Optional first-install production administrator; used only by the bootstrap CLI. Remove the password afterward.                                   |

## Commands and verification

```text
npm run dev            # Shared build, then Vite + tsx watch concurrently
npm run check          # ESLint, TypeScript for all workspaces, Prettier check
npm test               # Real PostgreSQL integration tests; no fallback/mocks
npm run test:ui        # Browser checks in an isolated test database schema
npm run build          # Shared contracts, server JS and frontend assets
npm start              # Run compiled Express server; set NODE_ENV=production
npm run format         # Format source and documentation
```

Integration tests create randomly named schemas **inside the dedicated test
database**, exercise migration up/down/up and seed 500 fictional participants,
then drop only their own schemas. They never truncate application tables. A
missing or inappropriate test URL fails the suite. The configured test role needs
schema creation rights.

The foundation suite covers authentication, session persistence/rotation/logout,
password hashing, live role enforcement, CSRF/origin rejection, login rate limits,
public response privacy, directory search/pagination, database-level duplicate and
simultaneous attendance inserts, event-scoped foreign keys, quantity checks,
eligibility counts and socket subscription/reconnect state recovery.
Phase 2 tests also exercise the real check-in API: 20 simultaneous public/staff
requests produce one attendance record and one check-in audit entry. They cover
credential rotation, closed/disabled registration, inactive participants, corrections,
version conflicts, event isolation, atomic imports, real XLSX parsing, upload limits,
logo sanitization, CSV escaping, committed notifications and in-flight registration
closure. The raffle suite covers 500-person frozen pools, 12 simultaneous draw
requests, idempotency, hidden identities before reveal, immutable entries/results,
restart recovery across the reveal deadline, previous-winner exclusions and prize
exceptions, confirmation/claims, exhausted stock, audited replacement chains,
empty-pool rollback and automatic confirmation. Browser tests exercise Canvas,
mid-spin refresh, public display privacy, mobile controls, snapshots and claims.

Browser tests need Chromium (`npx playwright install chromium`) or an installed
Google Chrome (`$env:PLAYWRIGHT_CHANNEL='chrome'` in PowerShell), TEST_DATABASE_URL,
and the four `SEED_*` account variables. They provision a separate temporary schema
with 300 fictional participants, run an isolated backend on 3100 and Vite on 5174,
and remove their schema afterward. Your development event is not modified.
To check the compiled Express deployment, first build, set
`$env:PLAYWRIGHT_PRODUCTION='true'`, then run `npm run test:ui`; this serves the
compiled app on 3100 without Vite. Unset that variable afterward for development
checks. Ports 3100 and 5174 must be free. Screenshots are saved under `.local/qa`.
Presentation checks cover the five persisted states, 720p/1080p/4K/4:3 layouts,
long names, native fullscreen and synthesized audio, offline spins, reconnects,
refresh without repeated confetti/chimes, reduced motion and blocked storage.

## Implemented interfaces

- `/login`: working authenticated sign-in, error feedback and role routing.
- `/admin`: responsive burgundy/ivory/gold console, database-backed counts, recent
  attendance, confirmed winner summaries, department progress and socket status.
- `/admin/events`: create/edit, activate/archive, registration settings, themes,
  sanitized PNG/JPEG branding and eligibility rules.
- `/admin/attendance`: roster import, direct registration, private photos, name/department search,
  attendance history, reasoned corrections and CSV export. The old Participants
  URL redirects here.
- `/admin/prizes`: prize creation/editing, category/order, quantity, previous-winner
  exception, image uploads, activation/deactivation and stock/claim counts.
- `/admin/wheel`: active-event draw console, current eligibility, participant-name Canvas
  wheel, synchronized spin, fullscreen, confirmation and audited redraws.
- `/admin/name-picker`: independent pasted-name wheel, admin-managed lists and pick history.
- `/admin/bingo`: admin-controlled 75-ball Bingo, patterns, draws and verified winners.
  Accepts commas/new lines for full names or spaces for single-word names.
- `/admin/winners`: paginated draw history, unclaimed/redrawn filters, claims and
  inspection of immutable participant snapshots and action history.
- `/admin/settings`: current account, database health and local deployment details.
- `/station`: authenticated attendance and photo review for registration staff.
  Only administrators can create registrations or correct attendance.
- `/operator`, `/operator/winners`, `/operator/prizes`: raffle-operator console,
  history and read-only prize collection. Operators can draw, confirm, redraw and
  record claims; only admins can edit event rules or prize definitions.
- `/attendance/:eventCode`: self-registration with name, department and a required
  photo/selfie; attendance is saved immediately. No public attendance directory.
- `/display/:eventCode`: read-only waiting/spinning/revealed/confirmed/claimed
  projector, participant-name Canvas wheel, festive effects, optional local sound,
  fullscreen, reduced motion and refresh/reconnect recovery. Add `?setup=1` for
  screen setup, or press S.
- `/display/name-picker/:eventCode`: matching read-only projector for the independent name picker.
- `/display/bingo/:eventCode`: read-only Bingo projector with recent calls, pattern and past winners.
- Attendance QR modal generates a local QR image for the page URL. Open the app
  through its LAN address before sharing a QR; localhost points to each guest's
  own device. This general QR opens the form; it is not proof of identity.

Reports links to the available attendance CSV; additional exports remain planned. Public access is
limited to active events. The seed leaves registration and self-service disabled.
All displayed timestamps use Asia/Manila. Design tokens
are in `apps/client/src/styles/index.css`; fonts come from local Fontsource
packages (Inter and Playfair Display under their included SIL Open Font Licenses).

## Run registration for an event

1. In **Events**, create or edit the event, then activate it. Activation closes
   registration until an administrator explicitly opens it.
2. In **Events ? Edit event**, enable **Open attendance registration**. Enable
   **self-registration** if guests should register on their phones.
3. In **Attendance**, select **Import roster** to upload a CSV or XLSX for the
   selected event. Headers such as `group,last_name,first_name,department` map
   automatically. Employee IDs are optional. Group values belong to the event
   and appear in the attendance table and CSV export. Re-import a nonblank
   group for a unique existing roster match to update the assignment.
4. Share **Attendance QR** or `/attendance/:eventCode`. Employees can type part
   of their name and select a roster suggestion to fill in their official name
   and department. Guests can enter those details manually. Both need a photo.
   **Take a selfie**
   opens the device camera picker where supported; **Choose photo** uploads an
   existing JPEG/PNG. Selecting a photo shows a preview before submission.
5. **Register and check in** records attendance against the selected roster entry.
   For manual registration, it reuses a unique match by name and department or
   creates the guest identity and attendance in one transaction. Ask the event
   team to review ambiguous names or existing attendance.
6. Admins use **Attendance ? Register attendance** to enter name and department
   and optionally add a photo. Saving immediately records present attendance.
   Registration staff can review attendance and photos through `/station`;
   creating registrations and correcting attendance remain admin actions.
7. Photos are limited to **2 MB** and **16 megapixels**, decoded, resized to at most
   **512?512**, stripped of metadata and stored as PNG bytes in PostgreSQL.
   Only authenticated admins and registration staff can retrieve photos.
   Public event/raffle responses and socket notifications never include them.
8. Request IDs make retries idempotent. Registrations serialize on the event row,
   so closing registration or starting a raffle cannot leave partial guests or
   change the frozen draw pool. New guests can register during a spin or while a
   winner awaits confirmation; they become eligible for future draws only. Corrected attendance must be restored by an admin;
   submitting the form again cannot reactivate it.
9. Search/filter Attendance by name, department or present/voided status. Admins
   can open **Attendance history**, supply a reason and void or restore a record.
   The original check-in, photo and audit history remain intact. CSV export remains
   available; existing event history and legacy credential APIs are retained.

Deploy the additive `004_direct_registration` migration with `npm run db:migrate`
before starting the updated application. No existing profiles, attendance or draw
history are deleted, and existing photos/credentials are never returned in list data.

## Run a raffle

**Prize to draw** is a shared, saved selection: changing it updates both the admin/operator
header and the public projector's prize name, image and waiting pool. It survives reloads.
Switching after a confirmed/claimed result prepares a waiting preview for the next draw;
the earlier winner remains in history. Selection is locked while a draw is spinning or
awaiting confirmation. Apply migration `005_prize_preview` with `npm run db:migrate` when updating.

1. Add prizes in **Prizes**: name, category, quantity, order, description and optional
   PNG/JPEG image. Quantity counts physical units, not prize definitions. Use the
   previous-winner exception for prizes whose category may award prior winners.
   Deactivate prizes to remove them from future draws without deleting history.
2. In **Events**, configure attendance/department eligibility, previous-winner
   exclusion and winner confirmation. Set each prize's spin duration in its prize editor
   (5–30 whole seconds, default 5, including the final slowdown).
   Only active participant profiles assigned to this event enter the pool. The
   overview count uses event rules; the selected prize's exception can change its pool.
3. Open **Wheel Picker** as an admin, or `/operator` as a raffle operator. Select
   the event and prize. Choose **Set up projector** or open
   `/display/:eventCode?setup=1` on the projector before drawing. Follow the
   screen setup and rehearsal instructions below.
4. Choose **Start the draw**. The server locks the event and prize, computes the
   eligible pool, persists the participant/prize/rule snapshots and one uniformly
   selected winner using Node `crypto.randomInt`, and reserves a prize unit before
   broadcasting the spin. There is one spinning/revealed draw per event. New
   registrations, first check-ins and additive assignments/imports stay open and
   affect future draws only. The projector briefly shows a top toast for new
   attendance, grouping quick arrivals without exposing names or photos. Registration
   retries and reconnects do not replay arrival notifications. Corrections, profile changes and prize/rule edits
   pause until the current draw is resolved.
5. Both wheels show eligible participant display names, with one segment per name.
   During a draw, labels stay pinned to the persisted snapshot. Public responses
   expose names only, without participant IDs, employee IDs or credentials.
   The pre-reveal animation target is sampled independently from the winner.
   The selected segment is sent only with the server-verified revealed winner;
   the wheel keeps moving while awaiting that response, then brakes onto that name.
   Winner announcements, effects and chimes wait until the wheel has landed, so
   a temporary animation segment cannot look like a different selected winner.
   Reduced motion lands directly on the verified segment. Disconnected displays cannot identify the
   winner from a local timer. The animation is a presentation of the saved
   result, not a second lottery. Database/host administrators with direct access
   can still read the pending winner; this is not a cryptographic commit/reveal proof.
   During a live draw, authenticated pool previews stay pinned to the full snapshot
   and other-prize pool requests are blocked, preventing a pending winner from being
   inferred by comparing before/after rosters. If the audience independently knows
   there is only one eligible participant, that result can naturally be inferred.
6. Refreshing, disconnecting or restarting Express cannot change the recorded
   selection. Clients recover stored timing and estimate server clock offset from
   response timing. When the server returns, overdue spins reveal the original
   result. Visual timing can differ slightly with LAN latency or a throttled tab;
   identity is always withheld until the server's reveal.
7. Confirm the winner, then confirm the prize claim when handed over. If confirmation
   is disabled in event settings, it happens automatically after reveal. Confirmed
   but unclaimed units stay reserved. A claim is idempotent and does not release stock.
8. For an absent/unresponsive recipient, request an **audited redraw**, with a reason
   of at least five characters. The original draw, winner, snapshot and reason remain.
   A replacement excludes every recipient in its redraw chain, even if the prize
   allows repeat winners. A failed/empty replacement rolls back the entire operation,
   leaving the original award reserved. Claimed prizes cannot be redrawn.
9. **Winners** lists all draws, including redrawn history. Filters apply to the
   current page; inspect the snapshot/audit after reveal to verify which participant
   was selected. Admins can correct an absent participant's attendance after the
   current draw is resolved if that person should be excluded from future prizes.

Draw/redraw requests carry a unique request ID. Retrying an uncertain request
returns the recorded draw rather than selecting again. Confirm and claim actions
are also idempotent. Do not use a new request ID to retry an unknown result; inspect
the current state first. The browser retains a request ID for in-page network retries.

## Use the independent name picker

Apply additive migration `006_name_picker` with `npm run db:migrate`. Open **Name Picker**
in the admin sidebar (`/admin/name-picker`) and select an event. Paste up to 500 names
(120 characters each). Use **Commas or new lines** to preserve full names, or **Spaces**
for single-word names. Empty entries and case-insensitive duplicates are removed.
Set **Spin duration (seconds)** (5–30 whole seconds, default 5) and choose whether
picked names should be excluded from later spins, then click
**Save list & reset picks**. Saving starts a fresh round and retains previous pick history.

Activate the event, open **Open name picker display** on the projector, and click
**Pick a name** from the admin screen. The saved list, spin and selected name synchronize
through server polling. The projector has the same festive effects, zoomed spin,
optional sound, fullscreen and reduced-motion setup as the raffle display.
Lists cannot change during a spin. Unsaved edits must be saved or discarded before picking.
Selections and snapshots persist in PostgreSQL; the server reveals the name only after
the recorded spin deadline. Reloading either screen recovers the same result.
Attendance, participant profiles, raffle eligibility and prize stock are unaffected.

## Host the Question Game

Apply migrations through `018_question_presets` with `npm run db:migrate`. Open
**Question Game** in the admin navigation and select an active event. Prepare a
question, four answers and the correct letter, then press **Show question**.
Only the question appears on the projector initially.
**Show question** introduces it with a short fade, upward slide and focus
transition. It plays once per host action, including repeated questions; polling
and refreshes do not replay it. Reduced motion disables the transition.
The entrance includes a brief gold star, falling snowflakes, holly and a festive
ribbon flourish. The decorations clear after about two seconds, stop in hidden
tabs, and are suppressed with reduced motion.

The **Question presets** section stores up to 100 prepared questions per event.
Enter a question and choose **Add to presets**, then **New question** to prepare
another. Use **Load question** on a saved card to edit it, **Save preset changes**
to update it, or **Remove preset** to remove it from the list. Saving, loading or
removing a preset does not change the live question or its recorded history.
Presets can be prepared for draft events, remain private to administrators, and
persist in PostgreSQL across sessions. Press **Show question** to put the loaded
question on the projector.

Use **Open game display** to open `/display/question-game/:eventCode` on the
projector. Press **Reveal A–D choices** when ready, and have players line up at
their chosen letter in the room. Set a countdown from 1 to 120 seconds and press
**Start countdown** to reveal the correct answer automatically. For a slower reveal,
press **Reveal next answer (A)** to show just A, then press again for B, C and D.
You can switch to **Reveal A–D choices** at any time to show the remaining choices
together. All four choices must be visible before starting the countdown or
revealing the correct answer. Each revealed choice is saved and shared with the
projector, including after a refresh. Each one-by-one reveal briefly spotlights
that letter and choice in a Christmas-themed modal, which closes automatically
or with Escape/the close button. Refreshes and bulk reveals do not replay the
spotlight; hidden tabs stop it and reduced-motion preferences disable its motion.
The newly revealed choice joins the board only after its spotlight closes, with
a brief card entrance; previously shown choices remain in place behind the modal.
**Show answer
now** reveals immediately, with or without a running countdown. **Clear display**
returns to the waiting screen. Recent questions can be loaded into the editor
and shown again; editing alone never changes the live display.

Questions, action versions, request keys and countdown deadlines persist per
event in PostgreSQL. The public API withholds choices before their reveal and
the correct letter until the server deadline or explicit host reveal. A
disconnected projector retains the last verified state and waits for server
confirmation before revealing. The projector is read-only; all game commands
require an administrator session and CSRF protection. This game uses physical
lineups and does not collect participant responses or scores.

## Host Bingo

Apply migrations through `008_bingo_prizes` with `npm run db:migrate`. Open **Bingo** in
the admin sidebar (`/admin/bingo`) and select an active event. Choose a preset
pattern or tap squares to create a custom one, then **Start first round**. The
center square is free. Patterns stay fixed for that round.

Open **Open Bingo display** on the projector (`/display/bingo/:eventCode`). Use
**Draw next number** on the admin screen to call a random remaining number from
the standard B1–15, I16–30, N31–45, G46–60 and O61–75 ranges. The read-only display
refreshes every second with the latest ball, six recent calls, complete called
number board, winning pattern and last 100 verified winners across rounds.
Fullscreen requires clicking its button on the projector.

Verify a player's physical card manually before recording their public display
name and **Amount or Prize**. Bingo does not generate player cards or automatically verify
claims. Multiple winners can receive the same amount or prize. Starting a new round clears called
numbers while retaining immutable rounds, calls and winner history in PostgreSQL.
Recording a winner shows a congratulations modal on the admin and projector screens.
The modal collects the current round's winners with their amounts or prizes, scales
from a single winner to multiple columns, and uses two columns on mobile. It remains
visible until dismissed, the next called number or a new round, and recovers after reloading.
Use the close button or Escape to dismiss it on that screen. Another recorded winner
reopens the modal with the updated group; dismissing the admin modal leaves the projector's open.
Draws and round changes serialize on the event, reject stale versions and
deduplicate request IDs. After a network error, **Retry saved action** safely
reuses the same request. Reloading recovers saved results. Attendance and raffle
data are independent from Bingo.

## Set up the projector

Open `/display/:eventCode?setup=1` on the projector computer. The setup dialog
changes this browser's preferences only: fullscreen, sound, volume, particles,
confetti and reduced motion. Choose **Start presentation** to hide it. The public
screen has no draw, confirmation, redraw or claim controls. Use the separate
authenticated operator console for those actions.

Press **S** for screen setup, **F** for fullscreen and **M** to enable/mute sound.
Escape closes setup or exits browser fullscreen. These shortcuts ignore text
inputs. Fullscreen support depends on the browser; browser fullscreen is an
alternative when the application reports it unavailable.

Sound starts muted. Click **Enable sound on this screen** or press M, then use
**Test reveal chime** and adjust volume before the event. Ticks follow the same
persisted spin timing as the wheel; a short chime accompanies a recent reveal.
All tones are synthesized with local Web Audio; there are no media downloads.
Preferences are saved per event/browser. A refresh requires a new sound gesture
even when sound was previously enabled. Browsers without storage or audio still
show the draw. OS reduced-motion settings take precedence over screen preferences:
the wheel stays static and particles, confetti and entrance animations stop.

The screen shows waiting, spinning, revealed, confirmed and claimed states from
the server. Before the first draw, it previews the first active prize with stock
in prize order and its aggregate eligible count; this is not the operator's prize
selection. During a draw, it uses the persisted prize and participant-count
snapshots. No participant directory is exposed. Winner name and department appear
only after the server reveals them.

Socket.IO changes trigger state refreshes, backed by two-second public state
polling. On an outage the screen retains its last verified state and shows a
connection notice. A completed visual spin cannot reveal a winner while offline.
Reconnection fetches the saved result. Reveal effects run once per draw per tab
session, only within eight seconds of the recorded reveal; confetti ends after
about five seconds. Refreshes, confirmation and claim changes do not replay it.
Hidden tabs pause effects and stop current tones. A stale recovered result appears
without a new celebration.

Before using the venue hardware:

1. Use the actual projector resolution, browser zoom and LAN address. Check the
   event title, longest expected winner name, prize image and footer at a distance.
2. Enter fullscreen and disable host sleep/notifications. Confirm the separate
   operator console remains available on its own screen/device.
3. Enable sound with a gesture, select the correct OS speaker output and test the
   chime at a comfortable venue volume. Verify M mutes immediately.
4. On a separate rehearsal event, run a draw through reveal, confirmation and
   claim. Verify both screens show the same persisted winner.
5. Disconnect only the display during a spin, reconnect and refresh. Check that
   it recovers the same result without another celebration. Refresh requires
   sound activation again.
6. Check reduced motion and ensure the audience can read the winner without
   animation. Restore the intended event and screen settings before guests arrive.

Automated browser checks exercise these software flows, including native audio
and fullscreen. Physical projector, speaker routing and venue-network checks must
be completed on site; they have not been verified by the automated suite.

## Provision a raffle operator

The first administrator is created by the existing bootstrap command. For additional
accounts, a trusted server operator with database/configuration access can run:

```powershell
$env:CREATE_USER_EMAIL = 'operator@example.test'
$env:CREATE_USER_NAME = 'Raffle Operator'
$env:CREATE_USER_ROLE = 'raffle_operator'
$raffleAccountPassword = Read-Host 'New password (at least 12 characters)' -AsSecureString
$env:CREATE_USER_PASSWORD = [System.Net.NetworkCredential]::new('', $raffleAccountPassword).Password
npm run users:create -w @wheel/server
Remove-Item Env:\CREATE_USER_PASSWORD
$raffleAccountPassword.Dispose()
```

Supported roles are `admin`, `registration_staff` and `raffle_operator`. The CLI
refuses duplicate emails and logs account provisioning without a password. It
reads CREATE_USER_EMAIL/NAME/ROLE/PASSWORD from the process environment or root
`.env`; remove any temporary password afterward. No account-management UI or
password-reset workflow is included yet.

## Architecture and security

`apps/client` owns routes, UI and TanStack Query state. `apps/server` separates
authentication routes/services/repository, event repository/overview service,
validation, middleware, database and socket setup. `packages/shared` owns API
contracts and shared Zod schemas. [AGENTS.md](AGENTS.md) records key decisions.

The schema contains all 13 requested entities, UUID keys, timezone-aware timestamps,
foreign keys, indexes, event-participant uniqueness, attendance uniqueness, one
active event, one spinning/revealed draw per event, one winner per draw and positive
prize quantities. Attendance references event assignment and station together to
prevent cross-event writes. Historical draw entries carry display snapshots.
The trigger-maintained awarded counter includes pending reservations and excludes
redrawn awards. A check constraint enforces `0 <= awarded_quantity <= quantity`.
Winner insertion reserves stock in the same transaction as the immutable snapshot.
Redraws release and re-reserve a unit atomically. Sealed snapshot entries, winner
identity and draw inputs/deadlines cannot be rewritten or deleted through ordinary
SQL writes. Application draw/winner history has no delete endpoint.

Phase 2 mutations acquire event row locks and audit committed changes. Check-in,
registration closure and corrections serialize on that event lock, backed by the
unique attendance constraint. Event activation also uses a database advisory lock.
Participant/event edits use version checks. Public attendance is rate limited to
30 attempts per minute per client IP; adjust the policy for a deployment that puts
all clients behind one NAT. Do not enable untrusted proxy headers to bypass it.

Passwords use Node scrypt with random 128-bit salts. Sessions use PostgreSQL,
HTTP-only SameSite=Lax cookies and an eight-hour fixed lifetime. Login regenerates
the session. Logout deletes it and disconnects its staff sockets. Private HTTP
requests reload account status/role from the database. Mutations require a
session-bound CSRF header; supplied Origin headers must match APP_ORIGIN.
Queries are parameterized and list inputs validated. Helmet provides security
headers/CSP; request logs redact cookies/tokens and omit bodies. Error responses
hide internal failures. Login/logout/bootstrap/seed, event/profile changes,
credential rotation, imports, stations, attendance, raffle transitions and claims
are audited. Selected winner identity is not included in pre-reveal audit details.

Sockets separate public/staff event rooms, validate active events and authenticate
staff subscriptions against current sessions. Public recovery returns a sanitized
persisted draw state, with winner name/department only after reveal and no employee
IDs, participant IDs or snapshot directory. Change notifications carry no identities;
clients refetch after commit. Future private socket payloads must add continuous
expiry/revocation checks. Reconnect invalidates cached data; draw state also polls
each second on the operator and every two seconds on the public screen. Public
state reads allow 360 requests/minute/IP, shared by displays behind that IP.
A server worker reconciles overdue reveals every 500 ms, with read
requests providing recovery as well. Socket.IO is not a persistence layer.

## Local-network production deployment

1. Provision PostgreSQL on loopback/private interfaces only. Use a dedicated
   database and restricted application account; use a separate migration owner
   where operationally possible. Never expose PostgreSQL to the public internet.
2. Set `NODE_ENV=production`, a strong SESSION_SECRET, DATABASE_URL and the exact
   LAN APP_ORIGIN. Build with `npm ci && npm run build`, then migrate explicitly.
3. For an empty production install, set the three `BOOTSTRAP_ADMIN_*` variables
   and run `npm run db:bootstrap -w @wheel/server`. It refuses an existing admin.
   Remove the bootstrap password afterward. **Do not seed fictional production data.**
4. Run `npm start` or install PM2 on the deployment host and run
   `pm2 start ecosystem.config.cjs`, then `pm2 save`. The configuration intentionally
   uses one process; multiple workers require a shared socket adapter and distributed
   rate limiting. Configure PM2's OS-specific boot service separately.
5. Serve UI/API/socket traffic from the same origin. In production Express serves
   `apps/client/dist`; no Vite server is required. Allow only the application port
   from your private event subnet using the host firewall. Do not port-forward or
   add a public tunnel. Keep `.env` and database backups access-controlled.

For example, with APP_ORIGIN `http://192.168.1.100:3000`, use `/admin`, `/station`,
`/attendance/christmas-2026` and `/display/christmas-2026` on that host. For LAN
development set APP_ORIGIN to the host's LAN address on port 5173 and browse that
address consistently; Vite proxies API and sockets to the configured PORT (default 3000).

**Use trusted local HTTPS for real credentials.** HTTP cookies cannot protect
against LAN traffic interception. An optional Nginx TLS example is in
`deploy/nginx.conf.example`. Issue a certificate for a local DNS hostname (or LAN
IP in its subject alternative names) using your organization's private CA, install
that CA as trusted on each client, and keep its signing key protected. Bind Express
to loopback, set APP_ORIGIN to the HTTPS hostname, COOKIE_SECURE=true and
TRUST_PROXY=true. Restrict direct Express access. A trusted HTTPS origin also
enables future camera QR scanning on phones; ordinary LAN HTTP is not a secure
camera context. Keyboard USB scanners and phone QR links are alternatives.

## Backup and recovery

Use PostgreSQL client tools matching the server version. Keep credentials in a
restricted `.pgpass`/`pgpass.conf` or inject PGPASSWORD temporarily; avoid passwords
in command history. Substitute your hostname, port and operator role:

```text
pg_dump -h 127.0.0.1 -p 55432 -U wheel -Fc -f wheel-backup.dump wheel_attendance
pg_restore --list wheel-backup.dump
createdb -h 127.0.0.1 -p 55432 -U wheel wheel_attendance_restore
pg_restore -h 127.0.0.1 -p 55432 -U wheel --no-owner --exit-on-error -d wheel_attendance_restore wheel-backup.dump
```

Stop application writes for an event handoff backup. Store encrypted copies on a
separate device and rehearse restoring to a **new** database before event day.
Verify participant/attendance/award counts and sign-in on the restored instance,
then point DATABASE_URL at it. Delete restored sessions (`DELETE FROM sessions;`)
and rotate SESSION_SECRET before reopening; do not reuse copied active sessions.
Back up configuration securely. Event logos, prize images and draw image snapshots are database-backed and included in
pg_dump; future filesystem-based assets will need their own backup. The server closes sockets, HTTP and database pools
on SIGINT/SIGTERM with a ten-second shutdown deadline.

## Known limitations and next phase

Event, attendance, raffle and projector workflows are implemented. Winner/prize
exports, PDF/print reports, camera
scanning, password reset, account-management UI and MFA remain unimplemented.
Additional accounts use the local provisioning CLI. Check-in credentials are issued
individually, without bulk delivery or email/SMS. There is no offline check-in queue;
stations need the local server and PostgreSQL available. Backups and trusted HTTPS
must be rehearsed on the actual deployment network. The snapshot/result guards
prevent ordinary application SQL edits; privileged database owners can disable
triggers and are outside the fairness threat model.

500-person snapshots, concurrent arrivals/draws, client refresh and server restart
are tested. A sustained multi-station load test, physical scanner/projector tests
and a full deployment recovery rehearsal remain. The Canvas renders a maximum of
60 decorative segments rather than 500 names. Run a rehearsal with your actual
hardware and network before the event.

Next implement **Phase 5**: the remaining CSV reports, security review, sustained
load checks and deployment/backup recovery rehearsals.
