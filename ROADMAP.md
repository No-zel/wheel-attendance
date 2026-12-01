# Wheel-attendance implementation roadmap

## Phase 1 — Foundation (completed)

- [x] npm workspaces: React/Vite client, Express server, shared contracts.
- [x] Local Christmas theme, accessible reusable controls, responsive admin shell.
- [x] PostgreSQL migrations for all core entities, constraints and indexes.
- [x] Development-only seed: event, departments, 300 participants, attendance, prizes, staff.
- [x] PostgreSQL-backed sessions, scrypt passwords, CSRF, role enforcement and validation.
- [x] Database-backed overview, event/participant browsing, public event landing pages.
- [x] Event-scoped Socket.IO authentication and overview invalidation/reconnection.
- [x] Lint, formatting, typecheck, production build and PostgreSQL integration tests.
- [x] Local setup, LAN deployment, backup/restore and operational documentation.

## Phase 2 — Event and attendance management (completed)

Implementation sequence:

- [x] Event CRUD, activation/archive, themes, logo sanitization and eligibility settings.
- [x] Participant CRUD, event assignment, department filters and guest support.
- [x] CSV/XLSX upload, column mapping, validated preview and atomic import.
- [x] Individual credential issuance/rotation and QR links; no public directory.
- [x] Atomic public/staff check-in, stations, scanner input and live counters.
- [x] Required-reason attendance correction, audit history and attendance CSV.
- [x] Real PostgreSQL concurrency/security tests, browser checks and updated operations guide.

Event create/edit/archive/activate, validated logo uploads, eligibility configuration;
participant CRUD, guest support, CSV/XLSX preview and mapping; per-person check-in
credentials, public and staff check-in, scanner support, audited corrections,
concurrent check-in tests and attendance reporting. Public participant discovery
must remain forbidden. Use event-participant composite foreign keys throughout.

## Phase 3 — Raffle engine (completed)

- [x] Prize CRUD, sanitized images, stock accounting, claims and unclaimed handling.
- [x] Shared eligibility queries, event/prize locking and immutable snapshots.
- [x] Uniform crypto.randomInt winner selection, request idempotency and audited redraw chains.
- [x] Persisted timing, automatic reveal/confirmation and restart recovery worker.
- [x] Authenticated admin/operator controls, winner history and audit inspection.
- [x] Anonymous Canvas wheel, server timing, public read-only draw recovery.
- [x] PostgreSQL concurrency/privacy/stock tests, 500-person pools, browser workflows and docs.

Prize CRUD and claims; eligibility engine; event row locking and prize reservations;
immutable snapshots; crypto.randomInt selection; synchronized Canvas animation;
persisted reveal times and restart recovery; confirmation and audited redraws.
Public draw payloads must omit identities until reveal. Document target-segment
inference risks. Test 500 participants, simultaneous draws, stock exhaustion,
winner persistence, exclusion rules and empty pools against real PostgreSQL.

## Phase 4 — Presentation (completed)

- [x] Dedicated projector layout for waiting/spinning/revealed/confirmed/claimed states.
- [x] Local SVG ornaments, restrained particles and one-shot reveal confetti.
- [x] Gesture-enabled Web Audio ticking/chime, volume and screen-only setup controls.
- [x] Reduced-motion support, stale-state recovery and no replay after refresh.
- [x] Public aggregate waiting preview without a participant directory.
- [x] Multi-viewport, offline/reconnect, audio and presentation-state browser checks.
- [x] Updated operating guide and on-site projector/audio rehearsal checklist.

Software checks cover 720p, 1080p, 4K, 4:3, mobile, long names, native browser
fullscreen/audio, reduced motion and an offline spin. The README contains the
physical projector/speaker rehearsal checklist; actual venue hardware remains
an on-site operational check.

## Phase 5 — Production readiness

CSV exports, security review, 500-person performance checks, deployment rehearsal,
TLS/firewall configuration, automated backup rehearsal and recovery tests.
Printable/PDF reports follow CSV. Do not describe Phase 1 as the finished product.
