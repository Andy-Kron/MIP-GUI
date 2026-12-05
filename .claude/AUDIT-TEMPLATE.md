# {{TOPIC}} Audit

**Erstellt:** {{YYYY-MM-DD}}
**Reviewer:** Claude ({{model}})
**Scope:** {{files in scope, line counts, modules}}
**Methodik:** {{audit lanes used, comparison baseline — CLAUDE.md §X, industry references, etc.}}

---

## Hauptergebnis

- **Overall-Zustand:** {{1-2 Sätze über Codebase-Gesundheit}}
- **Cleanup-Volumen:** {{dead lines / dead keys / duplication count}}
- **Refactor-Hebel:** {{top 1-3 highest-leverage extractions}}
- **UX-Upgrade-Potential:** {{vs industry benchmark, falls relevant}}

---

## Findings

### P0 — Bugs mit User-sichtbarem Symptom oder strukturelle Drift

> Tatsächliche Defekte mit user-perceptible Impact. Sofort-Fix, kein Approval nötig.

**P0-1 — {{kurze Beschreibung}}**
- Wo: [file:line](relative/path#Lline)
- Ist: {{aktuelles Verhalten + Symptom}}
- Soll: {{Ziel-Zustand}}
- Aufwand: {{min/h}}, {{Zeilen-Impact}}

**P0-2 — ...**

### P1 — Redundanzen / Substitutions-Kandidaten

> Mehrfach-Duplikation oder Custom-Pattern wo Framework-natives existiert. Extract-to-shell-Helper Kandidaten.

**P1-1 — {{kurze Beschreibung}}**
- Wo: {{mehrere file:line Referenzen}}
- Ist: {{Duplikations-Pattern}}
- Soll: {{Helper-Extraktion oder DaisyUI-native Substitution}}
- Aufwand: {{Zeit}}, {{Net-Reduktion in Zeilen}}

### P2 — Konsistenz-Cleanup ohne Verhaltens-Änderung

> Dead Code, drift, magic numbers. Reine Hygiene.

**P2-1 — Dead {{CSS/JS/i18n}}:**

| Lines | Block | Begründung |
|---|---|---|
| {{lines}} | {{selector/symbol}} | {{warum dead}} |

**P2-2 — ...**

### P3 — Nice-to-have / UX-Upgrades (nicht in diesem Refactor)

> Features oder Pattern-Adds aus Industry-Benchmark. Opt-in pro Item.

**P3-1 — {{Feature-Name}}** (analog {{Vendor}})
- Idee: {{1-line concept}}
- Aufwand: {{rough estimate}}

---

## Trade-offs & Risiken

- **{{Was NICHT anfassen}}** — {{Begründung mit Verweis auf CLAUDE.md §/S}}
- **{{Risiko-Pattern}}** — {{wie mitigieren}}
- **Phase X Risiko {{niedrig/mittel/hoch}}** — {{Begründung}}

---

## Umsetzungsplan

| Phase | Tasks | Aufwand | Risiko | Net-Reduktion |
|---|---|---|---|---|
| **A** | {{Cluster}} | {{Zeit}} | {{Level}} | {{Zeilen/Keys}} |
| **B** | {{Cluster}} | {{Zeit}} | {{Level}} | {{Zeilen/Keys}} |
| **C** | {{Cluster}} | {{Zeit}} | {{Level}} | {{Zeilen/Keys}} |

**Reihenfolge-Begründung:** {{warum diese Sequenz}}

---

## Industry-Benchmark *(optional)*

Vergleich gegen {{Vendor 1}}, {{Vendor 2}}:

**MIP_v5 konkurrenzfähig in:** {{Liste}}

**MIP_v5 könnte aufholen mit:** {{Liste}}

**MIP_v5 vor dem Feld in:** {{Liste}}

---

## Offene Entscheidungen vor Umsetzung

> Vom User vor Phase-Start zu klären. Erst nach Klärung beginnen.

1. **{{Frage}}?** Optionen: {{A | B | C}}
2. **{{Frage}}?**

---

## Strategische Empfehlungen *(optional)*

- {{Pattern für die Zukunft, periodische Hygiene-Cadence, etc.}}

---

## Umsetzungs-Snapshot ({{YYYY-MM-DD}}) *(wird nach Umsetzung gefüllt)*

### Erledigt
- **{{P0-X}}** {{kurze Beschreibung was getan wurde}}
- ...

### Skipped
- **{{P0-X}}** SKIPPED — {{Begründung}}

### Bekannte Verhaltens-Änderungen
- {{user-sichtbare Effekte für Doku / nächste Onboarding}}
