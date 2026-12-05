# Project Slash Commands

Custom commands available via `/{name}` in this project.

## `/audit-uxui`

Runs a comprehensive UX/UI consistency + reuse audit across CSS, HTML, JS, and i18n. Spawns four parallel audit lanes (CSS dead-code, HTML patterns, JS duplication, i18n hygiene), synthesizes findings into a dated `AUDIT-UXUI-{date}.md` at the project root using `AUDIT-TEMPLATE.md` as the structure.

**Output:** plan-only. No code changes. User approves phase-by-phase.

**Cadence:** **weekly** during active development (current phase). Switch to quarterly
once the project stabilizes / post-API-integration. Also re-run before any major
refactor or version bump.

**Reads:** CLAUDE.md (Stolpersteine + Design-Prinzipien), `AUDIT-TEMPLATE.md`, most recent prior `AUDIT-*.md`.

**Files involved:**
- `AUDIT-TEMPLATE.md` — structure/format
- `AUDIT-UXUI-{date}.md` — output (new file each run, prior audits kept as historical snapshots)
- `AUDIT-DAISYUI-2026-06-13.md` — reference example of completed audit format

---

## Adding a new audit type

Pattern: `.claude/commands/audit-{topic}.md` with frontmatter `description:` and a procedure section. Mirror `audit-uxui.md`'s structure:
1. Date-and-filename convention
2. Reference materials to skim (CLAUDE.md sections, prior audits)
3. Parallel agent lanes (3-5 work well — more is rarely worth it)
4. Synthesis into `AUDIT-TEMPLATE.md` format
5. End-of-turn summary asking user to approve phase

Constraints to include in every audit command:
- Do NOT execute the refactor — plan only
- Do NOT delete prior audit files
- Reference CLAUDE.md to filter intentional workarounds out of findings
- Output language: German (project convention)
