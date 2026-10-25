# Personal coach

## Goal

Offer optional, low-pressure guidance grounded in the user's own habits and chosen goals.

## Initial scope

Start with deterministic prompts from existing insights: adjust a schedule, reduce a target, or resume with one small action. Explain the evidence and let the user accept, dismiss, or disable suggestions. No generative AI is required for the first release.

## Future AI boundary

Any model-assisted coaching requires explicit opt-in, clear data disclosure, a privacy assessment, a minimal context payload, retention limits, and a way to delete or export interaction history. Journal content is excluded by default. Coaching cannot diagnose, make health claims, or automatically modify a user's habits.

## Acceptance criteria

- Every suggestion links to observed data and shows the sample/window.
- Insufficient evidence yields no suggestion.
- Applying a suggestion requires user confirmation and is undoable.
- Users can pause or disable all coaching.
- Guidance never frames missed habits as moral failure.
