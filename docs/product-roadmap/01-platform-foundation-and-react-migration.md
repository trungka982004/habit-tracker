# Platform foundation and gradual React migration

## Goal

Modernize the existing iframe-hosted JavaScript interface incrementally while retaining the working habit engine and server security model.

## Current constraints

The Next.js App Router hosts authentication and APIs; the main product UI is still static HTML/CSS/JavaScript under the legacy surface. MongoDB sync accepts a normalized workspace snapshot and validates allowed fields. The UI uses localStorage as the immediate source for offline actions.

## Implemented foundation slice

The legacy UI now uses a small browser repository boundary for workspace local-storage load/save and authenticated sync requests. Its contract is documented in `lib/workspace-contracts.ts`; the runtime adapter is `workspace-repository.js` and is mirrored beside the static UI. MongoDB credentials and session handling remain on the server. This is groundwork for page migration, not a completed React conversion.

## Target architecture

- Keep Next.js routes, server-only Mongo/auth modules, and API ownership checks authoritative.
- Extract shared domain rules into browser-safe pure modules with explicit types and date-only semantics.
- Migrate one page or component boundary at a time; avoid duplicating persistence ownership.
- Introduce a typed client repository interface for local persistence and sync status before moving page UI.
- Keep the legacy UI available behind a controlled migration boundary until feature parity is verified.
- Do not expose MongoDB/session secrets or authenticated API snapshots to service-worker caches.

## Migration sequence

1. Inventory DOM IDs, event handlers, state transitions, CSS tokens, and page-level render functions.
2. Establish shared design tokens and typed DTOs without changing user behavior.
3. Extract and document persistence/sync state transitions.
4. Port one low-risk page, compare behavior, and keep a rollback path.
5. Port Today and habit management only after recurrence/completion parity is demonstrated.
6. Remove legacy surface only after all flows, offline behavior, accessibility, and backup migration pass.

## Acceptance criteria

- No existing page disappears during incremental migration.
- One authoritative local state model drives each migrated feature.
- Offline updates remain immediate and queued for sync.
- API routes derive identity from server session, never client user IDs.
- Reduced motion, keyboard focus, dark/light palette, and narrow layouts work in both surfaces.
- Migration can be rolled back without data conversion loss.

## Release gate

Lint, production build, domain tests, authenticated API tests, a browser smoke flow, offline/reconnect verification, and a comparison checklist for migrated feature behavior.
