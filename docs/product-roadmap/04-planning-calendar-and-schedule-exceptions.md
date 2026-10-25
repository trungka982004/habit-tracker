# Planning calendar and schedule exceptions

## Goal

Give users a clear view of upcoming occurrences and let them intentionally pause or adjust a schedule without rewriting recurrence history.

## Domain rules

Keep recurrence as the repeating rule. Store dated exceptions separately with workspace/user ownership and types such as skip, add occurrence, or pause range. Exception precedence must be deterministic: a one-date override wins over a recurring rule; a pause suppresses occurrences unless an explicit add override exists. Date keys remain timezone-safe date-only strings.

## UX

Provide a month/week calendar and a compact agenda. Users can pause a habit for a date range, add a one-off occurrence, or skip a scheduled date. Show exception markers and restore controls. Never convert an exception into a permanent recurrence edit without confirmation.

## Data and sync

Exceptions are independently keyed by habit and date/range, versioned, user-scoped, and merged by key so unrelated devices do not overwrite each other. Backup migration adds optional exception records; old versions map to an empty exception list.

## Acceptance criteria

- Future occurrences are pending, not missed.
- Past completed history remains immutable when a future schedule changes.
- Pause/resume does not alter recurrence anchors.
- Calendar and dashboard use the same occurrence engine.
- Timezone/DST boundary tests cover date-only rendering and reminder display.
