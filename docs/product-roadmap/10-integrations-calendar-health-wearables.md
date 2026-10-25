# Calendar, health, and wearable integrations

## Goal

Explore useful connections only when users explicitly authorize them and integration value exceeds privacy and support cost.

## Phases

1. Calendar read/write for user-selected habit blocks, with conflict preview and clear ownership of events.
2. Platform health APIs only for narrowly defined, user-selected measurements that map to a chosen habit target.
3. Wearable support only through an approved provider and consent flow.

## Security and privacy requirements

- OAuth state validation, least-privilege scopes, server-side encrypted refresh tokens, rotation, and revocation.
- No credentials or health data in local logs, analytics, backups shared with third parties, or error strings.
- Explain what is read/written and provide disconnect plus provider-side revocation guidance.
- Make imported data provenance visible; do not silently turn a health signal into a completed habit.
- Minimize retention and support deletion requests.

## Acceptance criteria

Integration failure never blocks local check-ins. Users can review changes before calendar writes. Disconnect removes tokens and scheduled jobs. Imported records are deduplicated and auditable. Compliance obligations are assessed before deployment, not inferred from API availability.
