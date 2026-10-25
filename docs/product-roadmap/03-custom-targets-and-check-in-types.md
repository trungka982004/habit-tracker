# Custom targets and check-in types

## Goal

Let a habit record progress in a meaningful unit when a binary completion is too coarse, while retaining quick completion as the default.

## Scope

Support optional target value and unit per habit (for example, 20 minutes or 8 glasses), plus an optional numeric amount on an occurrence. Keep existing goal text compatible and do not reinterpret historical boolean check-ins without user consent.

## Data contract

Add `target: { value, unit }` to habit definitions and optional `amount` to completion records. Values must be finite, non-negative, bounded, and consistent with the habit's target unit. Completion status remains pending/completed/skipped/missed; partial values do not imply completion unless the user marks complete or reaches the configured target.

## UX

The quick action remains one tap. A secondary amount editor is available for habits with a target. Show target progress in Today and insights with unit labels. Users can change targets without rewriting past completion values.

## Acceptance and migration

- Existing habits and boolean completions load unchanged.
- Old backups restore with target and amount absent.
- New backups validate units and values before import.
- Completion-rate and streak rules remain based on occurrence status, not arbitrary amount thresholds.
- Mongo schema and sync validation reject NaN, infinity, negative, oversized, and mismatched values.

## Risks

Unit conversions are not inferred. Users choose the unit; changing a unit affects future entries and must not relabel historical amounts.
