# Product vision and principles

## Vision

Habitual helps people build routines that fit real life. The product should make it easier to choose a small action, return after interruptions, and learn from personal history without turning consistency into pressure.

## Audience and core job

The primary user wants a private, dependable place to choose habits, remember what matters today, record a check-in quickly, and understand progress over time. The product serves solo users first. Shared accountability is a later, explicit opt-in capability.

## Product principles

- **Local-first:** write to browser storage and update the UI before cloud sync; expose pending, synced, and failed states.
- **Private by default:** no public profiles, sharing, health access, or analytics export without explicit user intent.
- **Flexible schedules:** recurring intent is distinct from calendar dates, and intentional skips are not failures.
- **Explainable progress:** show the period, eligible occurrences, and calculation behind a metric.
- **Positive recovery:** help a user resume without guilt or punitive streak-loss copy.
- **Progressive complexity:** common actions remain one tap; advanced configuration is discoverable but optional.
- **Accessible motion and visuals:** respect reduced-motion settings, keyboard operation, semantic controls, and non-white surface palettes.
- **Compatibility:** protect existing data, import/export formats, and account isolation through additive migrations.

## North-star measures

Use aggregate, privacy-preserving product measures only after a consent and retention policy is approved:

- Weekly active users who record at least one scheduled occurrence.
- Median time from opening Today to first check-in.
- Percentage of local changes synchronized successfully within 24 hours.
- Week-four return rate, segmented by activation cohort.
- Percentage of users who can successfully export and restore a backup.

Never optimize solely for streak length, notification opens, or raw check-in volume. Do not collect journal text for product analytics.

## Decision framework

For each feature, answer: What user problem does it solve? Is it useful offline? What data is added? Can it be disabled or deleted? How does it work with skipped/missed occurrences? What happens when sync or an integration is unavailable? What evidence would cause us to remove it?
