# Habit templates and routine stacks

## Goal

Help users get started with a coherent set of habits without forcing them to configure each item individually. A routine stack is a named set of habits that can be applied together; habits remain independently editable after creation.

## Shipped first slice

Habit management offers curated starter packs and user-saved workspace routines. Applying a pack creates ordinary habit records through the current local-first workspace state and sync path. Each created habit has a stable generated ID, a typed recurrence, category, goal text, and current creation/start date. The pack can be applied repeatedly; duplicates are allowed because users may intentionally repeat a routine. Templates do not overwrite existing habits. Users can save selected habits as a named routine stack, edit its name and description, apply a copy later, and delete the saved routine without deleting previously created habits.

## Later custom-stack model

Add workspace-scoped routine records with `id`, `name`, `description`, `accent`, ordered `items`, `createdAt`, `updatedAt`, and `version`. A template item stores habit name, category, goal, recurrence, optional due time, and relative order. Applying a stack copies its configuration into new habit records; editing a resulting habit does not mutate the source stack. Deleting a stack never deletes applied habits. A user's custom template stays in the owning workspace unless explicitly exported.

## UX

- Add a “Start with a routine” action beside “Add habit” on My habits.
- Show pack intent, estimated duration, included habits, and schedule before applying.
- Let users deselect items and edit names/goals/schedule before creation in a later editor phase.
- Confirm the number of habits to be created; offer a direct route to edit them afterward.
- Show an empty state and preserve keyboard focus when the dialog closes.
- Starter packs: Morning reset, Evening wind-down, Focus block, and Gentle movement. Avoid health claims and keep all schedules editable.

## Data, sync, and migration

Curated starter packs remain static. Custom stacks are stored as a `routines` array in workspace payloads and as user-/workspace-scoped `routineStacks` MongoDB documents. Sync validates item names, categories, recurrence, schedules, colors, and limits. Version-4 backups contain routines; version-2 and version-3 backups migrate with an empty routine list. Payloads from older clients that omit `routines` leave stored stacks untouched. Custom stacks are copied into new habit records when applied; they are not linked back to those habits.

## Acceptance criteria

- A starter pack or saved stack creates its habits in local state and queues the existing debounced sync snapshot.
- Each created habit works with existing completion, recurrence, reminder, goal-link, archive/delete, and backup behavior.
- Applying a pack does not modify or remove existing habits or checks.
- Invalid or unsupported template recurrence is rejected before persistence.
- UI copy clearly explains that the resulting habits are independently editable.
- Custom stacks can be created, renamed, applied, and deleted; deleting a stack preserves its applied habits.
- Routine records remain isolated by authenticated user and workspace and survive backup/export/restore.

## Metrics and risks

Measure pack preview-to-apply and first check-in only with approved aggregate analytics. Risks include overwhelming users with too many defaults and accidental duplicate creation; mitigate with a clear preview and no automatic application.
