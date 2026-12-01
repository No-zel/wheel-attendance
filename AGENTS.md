# Engineering decisions

- This repository delivers Phases 1–4 of the supplied brief. ROADMAP.md tracks later work.
- npm workspaces use `apps/client`, `apps/server`, and `packages/shared`.
- Shared Zod contracts are the API boundary. Server business logic belongs in services;
  SQL belongs in repositories. Never return raw database rows containing credentials.
- PostgreSQL is required; no in-memory or mock fallback in application code.
- Sessions live in PostgreSQL. Use scrypt, HTTP-only SameSite cookies, CSRF tokens,
  explicit role checks and fail-closed public serializers. No default passwords.
- Attendance and draw relationships use composite event/participant foreign keys.
  Critical raffle writes must use transactions and event/prize row locks in Phase 3.
- Socket room subscriptions validate event visibility and authentication. Public wheel
  labels contain eligible display names only; never identify the selected winner before reveal.
- Use local font packages/assets only. Display dates in Asia/Manila.
- Run `npm run check`, `npm test`, and `npm run build` before delivery.
  Integration tests require TEST_DATABASE_URL with a database name ending `_test`.
- Development seed is explicit, transactional, development-only, and refuses a
  populated database. Do not introduce production demo credentials or fixtures.
- Do not overwrite an existing `.env` or alter a pre-existing PostgreSQL cluster.
- Attendance, closure, corrections and pool mutations serialize on the event row.
  Acquire multi-event locks in UUID order. Activation also takes an advisory lock.
- Participant profiles are global; attendance, credentials and assignment are event-scoped.
  Never hard-delete a participant's event history. Corrections require a reason and version.
- Registration now saves attendance directly. There is no separate Participants screen.
  Self-registration asks only for name, department and a required photo/selfie; admin
  registration may omit the photo. Internal identity rows preserve raffle and attendance history.
  Registration photos are bounded, decoded, metadata-stripped, resized and stored in
  attendance bytea. Photo reads require admin or registration_staff; never expose them publicly.
  Registration requests are idempotent and serialize with event closure and draw creation.
- Public QR links carry secrets in fragments, cleared after loading. Store only SHA-256
  hashes of random credentials; issue them once and never include them in logs or audits.
- Browser tests start their own Vite/Express servers and disposable PostgreSQL schema
  in TEST_DATABASE_URL. Never mutate the development event for browser test setup.
- Logos are decoded/resized into PostgreSQL bytea; no filesystem upload directory.
  CSV/XLSX uploads are memory-only, bounded, previewed and revalidated transactionally.
- Raffle selection uses crypto.randomInt once per persisted draw. Request IDs deduplicate
  retries. Spin timing, prize/rule/participant snapshots and winner persist atomically.
- Both admin and public wheels show participant names, as explicitly requested.
  Pre-reveal Canvas targets remain independent from winner ordinals. Only expose the
  selected segment with the verified winner after reveal, then settle the wheel on it.
  Public wheel labels expose display names only, never credentials, employee IDs or full snapshots.
  Pin authenticated pool previews to the live snapshot too; removing the pending
  winner from a preview would disclose the selection through roster differences.
- Migration 003 seals snapshots when the winner is inserted. Database triggers protect
  history and maintain awarded_quantity; a check constraint prevents over-allocation.
  Redraws retain original results and exclude the entire replacement chain.
- Reveal recovery runs every 500 ms and on state reads. Never use process memory as the
  source of truth for pending winners. State reads use a consistent database snapshot.
- Raffle operators can draw/confirm/redraw/claim; prize/rule editing stays admin-only.
  Privileged database owners remain outside the anti-tampering threat model.
- The public projector is read-only. Screen setup changes local preferences only;
  fullscreen and synthesized Web Audio require browser gestures. Never autoplay sound.
- Presentation timing must not identify the winner locally when disconnected. Retain the
  last verified state and recover through public HTTP/Socket.IO state invalidation.
- Celebrate each draw at most once per tab session, only within eight seconds of its
  persisted reveal. Honor reduced motion, stop hidden-tab effects and release resources.
- Waiting previews expose eligible display names, counts and active prize branding.
  Never expose private participant profiles. Pre-reveal targets remain independent of winner identity.
