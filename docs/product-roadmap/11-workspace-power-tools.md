# Workspace power tools

## Goal

Make larger habit libraries easier to organize without making the everyday Today flow heavier.

## Candidate capabilities

- Bulk archive, restore, category change, and schedule adjustment with preview.
- Workspace-level search and saved filters.
- Duplicate a habit or copy a routine into another workspace.
- Workspace-specific reusable templates and ordering.
- Export selected records while preserving the complete backup path.

## Data rules

All operations are scoped to the selected workspace and authenticated owner. Bulk edits are validated as a single operation and preserve completion history. Cross-workspace copy generates new IDs and never copies journal data or check-ins unless the user explicitly selects and previews those records.

## UX and acceptance criteria

- Preview affected record counts and summarize changes before bulk commit.
- Undo is offered for reversible edits.
- Search is keyboard accessible and works offline.
- Export subsets identify excluded data clearly and remain versioned.
- Mongo sync and local persistence share one normalized representation.
