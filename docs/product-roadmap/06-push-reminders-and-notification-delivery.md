# Push reminders and notification delivery

## Goal

Deliver opted-in reminders when Habitual is closed, beyond the current foreground-only browser scheduler.

## Operational prerequisites

Requires HTTPS deployment, service-worker push support, VAPID key management, a durable push-subscription store, a server scheduler/queue, expiry cleanup, delivery telemetry, and documented opt-out/deletion behavior. A browser timer is not a reliable background scheduler.

## Data and security

Store encrypted subscription secrets scoped to the authenticated user/device. Never include private journal content or unnecessary habit details in push payloads. Use opaque notification IDs and fetch details after app open when needed. Validate subscription ownership and protect subscription endpoints against CSRF/replay.

## Scheduling

Schedule by each habit's IANA timezone and applicable weekdays. Respect workspace quiet hours and per-habit overrides. Deduplicate by user, habit, local date, and reminder type. Retry transient delivery failures with capped exponential backoff and expire stale subscriptions after provider rejection.

## UX and acceptance

- Explain delivery limits and request permission only after a user action.
- Users can pause all reminders and remove individual device subscriptions.
- Snooze is persisted with a bounded expiry and does not create repeated spam.
- Weekly review notifications deep-link to the review page after authentication.
- Admin tools can disable delivery globally during an incident.
- Foreground reminders continue to work if push is unavailable.

## Rollout

Begin with internal devices, then a small opt-in cohort. Monitor queue delay, provider errors, duplicate rate, and opt-out rate without logging notification content.
