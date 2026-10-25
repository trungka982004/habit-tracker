# Accountability and sharing

## Status

Future optional capability. Habitual remains private by default; no sharing is implied by a workspace or an invitation.

## Scope

Allow a user to invite a specific person to a specific shared space or selected progress summary. Do not expose journal notes, account email, full schedule, or unrelated workspaces by default. Consent must be granted by both participants and revocable immediately.

## Security model

Use separate membership and invitation records with scoped roles and explicit resource permissions. Invitations are single-use, expiring, rate-limited tokens stored hashed. Every query validates membership and resource scope server-side. Add audit events for membership changes without recording private content.

## UX and acceptance

- Preview exactly what will be shared before invitation.
- Revoke access and remove a member without data deletion ambiguity.
- Shared progress uses aggregate statuses unless detailed access is specifically granted.
- Show clear ownership and export/delete implications.
- Test cross-user access, invite replay, expiry, revocation, and offline cached data isolation.

## Readiness gate

Complete threat modeling, abuse reporting, retention policy, support workflows, and legal/privacy review before public release.
