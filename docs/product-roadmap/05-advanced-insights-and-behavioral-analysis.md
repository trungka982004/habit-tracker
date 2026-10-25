# Advanced insights and behavioral analysis

## Goal

Turn recorded history into small, accurate observations users can act on, with transparent evidence and sufficient sample sizes.

## Insight catalog

- Strongest/weakest weekday for a selected habit.
- Completion trend against the preceding comparable period.
- Consistency by routine, category, or habit.
- Time-of-day distribution only when check-in timestamps exist and the user enables it.
- Schedule fit: compare completion on scheduled occurrences, not unscheduled calendar days.

## Calculation and privacy rules

Use deterministic, explainable calculations first. Every insight includes date range, sample count, and comparison baseline. Suppress results below a defined minimum sample threshold. Skips are excluded from failure denominators; missed occurrences count according to the shared habit engine. Journal text and mood are never used for behavioral profiling by default.

## UX

Let users select a range and habit. Explain why the insight appears and provide a “not useful” dismissal. Avoid causal claims. A suggestion must be reversible and must not change schedule/reminder settings automatically.

## Acceptance criteria

- All charts and statements use the central recurrence/status engine.
- Empty or insufficient history produces an honest empty state.
- Period comparisons use equivalent completed date ranges.
- Derived analytics can be deleted by clearing the source history; no duplicate private content is stored.
- Visualizations have text summaries and keyboard/screen-reader equivalents.
