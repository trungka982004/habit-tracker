# Habitual product expansion roadmap

This roadmap turns the next stage of Habitual into sequenced, reviewable product work. It is based on the current local-first Next.js shell, legacy browser UI, authenticated user-scoped MongoDB sync, typed recurrence engine, goals, insights, journal, reminders, workspaces, and backup format.

## How to use these plans

Each plan is a product and engineering specification, not authorization to ship every idea at once. Implement one vertical slice at a time, preserve local-first behavior, validate server inputs, scope cloud data to the authenticated user, and update backup migration and docs when data formats change. Feature flags or staged rollout should be used for changes with external delivery dependencies.

## Sequence

| Order | Plan | Outcome | Dependencies |
|---|---|---|---|
| 0 | [Vision and principles](00-product-vision-and-principles.md) | Shared product rules and measurable north stars | None |
| 1 | [Platform foundation](01-platform-foundation-and-react-migration.md) | Gradual interface modernization without losing legacy features | None |
| 2 | [Habit templates and routine stacks](02-habit-templates-and-routine-stacks.md) | Curated multi-habit starts and eventual reusable stacks | Platform foundation optional |
| 3 | [Targets and check-in types](03-custom-targets-and-check-in-types.md) | Measurable habits and richer completion records | Habit engine |
| 4 | [Planning and calendar](04-planning-calendar-and-schedule-exceptions.md) | Plan changes, pauses, and schedule exceptions | Habit engine |
| 5 | [Advanced insights](05-advanced-insights-and-behavioral-analysis.md) | Explainable, user-controlled analysis | Completion history |
| 6 | [Push reminders](06-push-reminders-and-notification-delivery.md) | Reliable server-triggered reminders when app is closed | PWA, deployment scheduler |
| 7 | [Personal coach](07-personal-coach.md) | Opt-in, evidence-based suggestions | Insights, consent controls |
| 8 | [Retention and motivation](08-retention-milestones-and-motivation.md) | Constructive milestone experiences | Completion history |
| 9 | [Accountability and sharing](09-accountability-and-sharing.md) | Explicitly shared progress with privacy controls | Auth, invitations, policy review |
| 10 | [Integrations](10-integrations-calendar-health-wearables.md) | User-authorized calendar and health integrations | OAuth/token vault, consent |
| 11 | [Workspace power tools](11-workspace-power-tools.md) | Bulk operations, workspace templates, export tools | Workspace model |
| 12 | [Quality and release operations](12-release-testing-observability-privacy.md) | Confidence gates, incident readiness, privacy review | All production capabilities |

## Product north stars

- Users can record an occurrence quickly, even offline.
- A local change remains visible and recoverable if sync fails.
- Habit data is private by default and every cloud access is user-scoped.
- Metrics explain their denominators and do not shame users.
- New capabilities are optional when they add complexity or external data access.
- Existing recurrence, completion, goal, journal, workspace, backup, and sync behavior remains supported.

## Delivery rules

1. Inspect existing implementation and relevant framework guidance before changing architecture.
2. Define the data contract, migration path, offline behavior, and acceptance criteria before implementation.
3. Prefer additive, repeatable migrations. Never rely on destructive collection replacement for new features.
4. Keep external integrations disabled until credentials, consent, and operational monitoring are ready.
5. Run the repository's lint, build, and automated test commands when the task or release gate requests verification.
6. Update README and the applicable roadmap plan as shipped behavior changes.
