# Release quality, observability, and privacy

## Quality gates

- Unit coverage for recurrence boundaries, sync conflicts, backups, reminder rules, authorization, and validation.
- Mongo integration coverage with disposable/test database isolation.
- Browser E2E for registration, returning sign-in, habit create/check-in/refresh, backup restore, and offline/reconnect.
- Accessibility review for keyboard, screen-reader names, focus order, contrast, zoom, touch targets, and reduced motion.
- Production lint/build plus dependency and secret scanning.

## Observability

Use structured, allow-listed event names and non-sensitive error codes. Never log passwords, session tokens, Mongo connection strings, journal content, precise personal health data, or arbitrary request bodies. Track service health and sync outcomes with aggregation and retention limits.

## Operational readiness

- Document deployment variables and secret rotation.
- Configure database backup and a restore drill.
- Define health checks, incident owner, rollback path, and maintenance-mode controls.
- Separate development/staging/production data and credentials.
- Review rate limits, auth abuse controls, database indexes, and transaction deployment requirements.

## Release checklist

1. Confirm backup version and migration behavior.
2. Verify no client bundle contains server-only values.
3. Run lint, build, automated tests, and critical E2E flows.
4. Test offline actions, delayed sync, conflict resolution, and account switching.
5. Verify rollback and database restoration on staging.
6. Review privacy copy, notification permissions, and data deletion behavior.
7. Monitor errors and sync backlog after rollout with a rollback threshold.
