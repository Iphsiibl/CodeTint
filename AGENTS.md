# AGENTS.md

## Agent skills

### Issue tracker

Issues live in GitHub Issues for `Iphsiibl/CodeTint`, driven by the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Five canonical roles, each label string equal to its name. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` at the repo root, plus `docs/adr/` for the decisions worth keeping. See `docs/agents/domain.md`.

### Coding standards

Five rules a review enforces, each with the check that holds it. See `CODING_STANDARDS.md`.

### Syntax trees

`node scripts/dump-tree.mjs "<snippet>"` prints the tree with the field names the role model keys on. Reach for it when a role or an outline entry comes out wrong, before writing a probe of your own.
