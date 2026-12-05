---
description: Run a comprehensive UX/UI consistency + reuse audit across CSS, HTML, JS, and i18n. Produces an AUDIT-UXUI-{date}.md report using the project's audit template.
---

# UX/UI Audit Command

You are running a systematic audit of the MIP_v5 codebase. Goal: detect dead code, duplicated patterns, visual drift, and reuse opportunities. Output is a dated audit report.

## Procedure

1. **Today's date:** read the system reminder's `currentDate` field. The output filename will be `AUDIT-UXUI-{YYYY-MM-DD}.md` at the project root.

2. **Reference materials (read briefly to ground context, do NOT exhaustively re-read):**
   - `CLAUDE.md` §9 Fallen (S15–S40) — known intentional workarounds; do NOT flag these as drift
   - `CLAUDE.md` §9 Konventionen (1–20) — current conventions
   - `.claude/AUDIT-TEMPLATE.md` — output format
   - Most recent `AUDIT-*-{date}.md` files for "what was found and fixed last time" — don't re-report items marked Erledigt unless they regressed

3. **Launch four parallel audit lanes** as Agent tool calls in a single message (run in foreground, NOT background — you need the results):

   **Lane 1 — CSS dead-code & redundancy** (general-purpose agent)
   - Scope: `css/input.css` (~2500 lines)
   - Find: classes defined but never referenced in `*.html` or `js/*.js` (account for template-literal dynamic classes via `@source inline` safelisting); redundant overrides; `!important` outside `@media print`; `font-size:` literals (forbidden per §9 Konvention 6); custom shadow/color tokens that are no longer used; DaisyUI-native substitution candidates.
   - Exclude: anything justified in an S*-Falle comment or documented in CLAUDE.md.

   **Lane 2 — HTML cross-page consistency** (general-purpose agent)
   - Scope: all `*.html` at project root except `help*.html` (standalone, light-only).
   - Find: card-width-cap drift, action-bar non-adoption, form-control sizing inconsistencies (`.input` vs `.input-sm` vs `.el-compact`), `.card-actions` gaps (§9 Konvention 13), tabs styling drift, file-input pattern leftovers, sticky-thead class misuse, empty-state markup variation, heading hierarchy, breadcrumb skeleton, inline `style=""` attributes, breakpoint inconsistency (`lg/xl/2xl`).

   **Lane 3 — JS module duplication** (general-purpose agent)
   - Scope: `js/*.js`
   - Find: helpers re-declared per module that should be in `mip.shell.js` (sort family, badge, search-input, file-picker, download-blob, showSec/READ_ONLY_SECS/SEC_MAX_W triad, dirty-tracking wrappers, focus-trap, drawer shadow-state guards); `localStorage.setItem` bypassing `safeLocalStorageSet`; uses of `renderTabs`/`renderBadge`/`renderSearchInput`/`flashRow` that should be calls but aren't; magic numbers (timeouts, durations).

   **Lane 4 — i18n hygiene** (general-purpose agent)
   - Scope: `lang/de.json` keys vs `data-i18n[*]` attributes in `*.html` and `t("key")` / `t('key')` calls in `js/*.js`.
   - Find: dead keys (in JSON, never referenced — careful with exact-match); missing translations (referenced from code, no JSON entry → English fallback at runtime); case-only duplicates; entity-encoding drift (`&amp;` in HTML vs `&` in JSON); hyphen/space drift (`TS-ID` vs `TS ID`); 5-10 representative un-i18n'd English literals to gauge systematic gaps.

   Each lane writes findings as `file:line` references with 1-line description + recommended action. Cap each lane's report at ~1200 words. Lane 4 may be shorter.

4. **Synthesize the four reports into an `AUDIT-UXUI-{date}.md` file** using `.claude/AUDIT-TEMPLATE.md` as the structure:
   - **Hauptergebnis** — 4 bullets (overall state, cleanup volume, top refactor lever, UX upgrade potential vs prior baseline).
   - **P0** — actual bugs (user-visible symptoms, structural drift, missing i18n that breaks the DE build, memory leaks, race conditions). Each: file:line, Ist, Soll, Aufwand.
   - **P1** — redundancies and substitution candidates. Each: file:line refs, duplication pattern, helper extraction recommendation, Aufwand + line-savings.
   - **P2** — dead code (CSS / i18n) + HTML drift + magic numbers. Tables for bulk dead-code findings (lines / block / why-dead). Each drift: file:line, fix.
   - **P3** — UX upgrades from industry benchmark (optional section, only if comparison adds value). Each: idea, Aufwand.
   - **Trade-offs & Risiken** — what NOT to touch (point at §9 Fallen + Konventionen), risk-level per phase.
   - **Umsetzungsplan** — A/B/C/D phases with tasks/Aufwand/Risiko/Net-Reduktion table.
   - **Offene Entscheidungen** — questions to clear with user before starting work.

5. **At the end, write an end-of-turn summary**: "Audit saved to `AUDIT-UXUI-{date}.md`. Top-N findings: …. Ready to start refactor — which phase first?"

## Important constraints

- **Do NOT execute the refactor.** This command produces a *plan* only. User approves phase-by-phase.
- **Do NOT delete the previous audit file.** Audits are snapshots — they accumulate as historical record.
- **Reference CLAUDE.md §9 Fallen and Konventionen throughout.** A finding that conflicts with a documented intentional workaround is a false positive — drop it.
- **Industry comparison (Lane bonus)**: if the user's prompt or recent conversation context suggests they want a competitor-benchmark angle (e.g. "compare to AppearTV"), add a Phase 5 P3 section. Otherwise skip it — keep the audit focused on internal hygiene.
- **Output language**: German (mirror existing AUDIT-*.md files and CLAUDE.md).
- **Code comments in findings**: English (per `feedback_code_comments_english.md`).

## When to use

- **Weekly hygiene sweep** (current cadence — project is in active development,
  features land daily, dead code + drift accumulates fast). Consider switching
  to quarterly once the codebase enters stabilization / post-API-integration.
- Before a major refactor or version bump
- After a long burst of feature work
- When CHANGELOG.md has accumulated several feature sessions since the last audit

## When NOT to use

- For a targeted single-component audit (just spawn one Agent directly with a focused prompt)
- For a security/dependency review (different lanes — use a dedicated command)
- For investigating a specific bug (use Explore agent on the symptom instead)
