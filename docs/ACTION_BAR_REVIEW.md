# Action-Bar — UX/UI-Bewertung (Diskussionsstand)

Status: **offen, Diskussionsgrundlage** — noch nichts umgesetzt. Bewertung auf Basis des Codes
(`.action-bar` in `css/input.css`, `mountActionBar` in `js/mip.shell.js`, Einbindung in
`mip.input.js` / `mip.processing.js` / `mip.output.js`), ohne Screenshot-Review.

## 1. Aufgaben der Bar (vom Nutzer festgelegt)

1. **Markant auf Änderungen hinweisen** und Verwerfen / Übernehmen anbieten.
2. **In seltenen Fällen** eine Fläche für kontextabhängige Aktionen bieten, die im Vordergrund sichtbar
   sind und sich je nach Aufgabe ändern (Beispiel: Processing › LCN — bei ausgewählten Services zeigt die
   Bar dynamisch, was der User tun kann, „Select services, then number them“ → „Number selected…“).

**Anforderung:** Die Bar muss markant und gut sichtbar sein. Bei großer Informationsfülle muss der User
Verwerfen/Übernehmen stets im Blick haben.

→ Folge für die Bewertung: Die laute Oberfläche (Teal-Tönung + Schein + Rahmen) ist **gewollt** und kein
Mangel. Eine frühere Empfehlung, sie zu beruhigen, ist verworfen.

## 2. Ist-Zustand

- Sticky am unteren Rand (`bottom: 0.75rem`, `z-index: 30`), `rounded-box`, `max-w-screen-xl mx-auto!`
  (von jeder der drei Seiten selbst gesetzt).
- Oberfläche: 5 % Teal-Tönung (`--tint-primary-faint`), Teal-Schein (`--shadow-around`), Linie `divider`.
- Rechts Discard (`btn-ghost`) + Apply (`btn-primary`; Input: „Apply and scan“). Beide immer klickbar
  (Konvention 11).
- Ungespeicherte Änderungen: nur `action-bar-dirty` = 2 px Rahmen in `--color-warning`.
- Kontext-Segmente links von Discard/Apply, von den Seiten per `querySelector(".ms-auto").before()` eingehängt:
  - **Output:** „Quick settings“ (`btn btn-outline btn-primary`, 40 px), SPTS-Auswahl-Pille
    `btn-sm btn-info rounded-full` „n selected ×“.
  - **Processing › Programs:** MPTS-Hinweis (ab `lg`), MPTS-Output-Button unterhalb des Inline-Breakpoints.
  - **Processing › LCN:** Hinweis „Select services, then number them“ (ab 64rem, per `matchMedia`),
    „Number selected…“ (`btn-sm btn-outline btn-primary`, 32 px, deaktiviert ohne Auswahl, unter 40rem nur Icon).
    Auswahlzahl steht nur im Dialog, nicht in der Bar.
- Absicherung: Leave-Guard (`MIP_DIRTY`), Toast bei ungültigen Werten, Erfolgs-Toast nach Apply (Processing).
- Seitenhintergrund `bg-base-200`, Karten `base-100`.

## 3. Kernbefund

Die Bar ist **immer sichtbar** — aber ihr wichtigster Moment, der Wechsel zu „jetzt gibt es etwas zu
speichern“, ist **am schwächsten**:

- Einziges Signal ist der gelbe 2-px-Rahmen — kein Wort, kein Icon, keine Anzahl (obwohl `changeCount()`
  existiert).
- `--color-warning` (amber-500) hat gegen Weiß / `base-200` nur ca. **2:1** → verfehlt **WCAG 1.4.11**
  (≥ 3:1 für grafische Elemente) im Light-Theme.
- Apply sieht im sauberen und im geänderten Zustand gleich aus und ist immer das lauteste Element.
- Die Bar ist schon im Ruhezustand laut → der Rahmen eskaliert kaum.
- Doku-Drift: CSS-Kommentar sagt „Opaque base-100“, `markDirty`-Kommentar verspricht einen
  „one-shot warning pulse“, den es nicht mehr gibt.

## 4. Bewertungsmatrix

Skala 1–5 (5 = sehr gut), Gewicht 1–3.

| # | Kriterium | Gew. | Note | Begründung |
|---|---|:-:|:-:|---|
| **Aufgabe 1 — Änderungen melden, verwerfen, übernehmen** |||||
| 1 | Dauerhafte Sichtbarkeit | 3 | 5 | Sticky, über dem Inhalt, unter Modals; Discard/Apply auf langen Seiten stets im Blick. |
| 2 | Abhebung vom Inhalt | 2 | 4 | Schein trennt klar; 5 % Tönung unterscheidet sich kaum von weißen Karten. |
| 3 | Markanz des Änderungs-Zustands | 3 | 2 | Nur Rahmen, zu wenig Kontrast, Apply unverändert, keine Anzahl. |
| 4 | Status ohne Farbe / Screenreader | 2 | 2 | Nur Farbe (WCAG 1.4.1), keine Live-Ansage; Sub-Tab-Pips ebenfalls nur Farbe. |
| 5 | Commit-Buttons | 2 | 4 | Rangfolge ghost/primary, immer klickbar, „Apply and scan“ benennt die Folge. |
| 6 | Absicherung | 1 | 4 | Leave-Guard, Toast bei ungültigen Werten, Erfolgs-Toast. |
| **Aufgabe 2 — Kontextaktionen** |||||
| 7 | Fläche vorhanden, dynamisch | 1 | 4 | Segmente werden je Render aktualisiert, Umbruch auf zwei Zeilen möglich. |
| 8 | Verständlichkeit des Kontexts | 2 | 3 | LCN am Desktop gut (Hinweis + deaktivierter Button); unter 1024 px kein Hinweis, unter 640 px nur deaktiviertes Icon (`title` fehlt auf Touch); Auswahlzahl nicht in der Bar. |
| 9 | Konsistenz zwischen Seiten | 2 | 2 | Output: Pille in der Bar; LCN: Zahl nur im Dialog; MPTS: im Panel-Kopf. Zwei Button-Höhen (40/32 px), drei Stile. |
| 10 | Trennung Kontext ↔ Commit | 1 | 3 | Kein Trenner; Kontextaktion rutscht beim Umbruch in die Commit-Zeile; zwei Teal-Elemente konkurrieren mit Apply. |
| **Gestaltung & Technik** |||||
| 11 | Kit-Konformität | 1 | 3 | Tönung = Projekt-Abweichung, durch das Ziel gerechtfertigt, aber nicht als solche dokumentiert. |
| 12 | Responsive | 2 | 3 | Nicht-Standard-Breakpoints `min-[36rem]`/`min-[40rem]`; 64rem per `matchMedia` in JS. |
| 13 | Barrierefreiheit Struktur | 1 | 2 | Schlichtes `div`, kein `role="toolbar"`, kein Name. |
| 14 | Wartbarkeit | 1 | 3 | Einhängen per `querySelector`, `max-w`/`mx-auto!` dreifach in den Seiten. |

**Ergebnis:** Aufgabe 1 **3,5** · Aufgabe 2 **2,8** · Gestaltung & Technik **2,8** · **gesamt 3,2 / 5**

Kurzurteil: Sichtbarkeit 5/5, Änderungs-Markanz 2/5 — genau die Hauptaufgabe ist der Schwachpunkt.
Die Kontextfläche ist da, folgt aber keinem gemeinsamen Muster.

## 5. Empfehlungen (Entwurf, priorisiert)

**P1 — Aufgabe 1: zwei klar unterscheidbare Zustände**
1. **Ruhe:** heutige Bar; Apply bleibt klickbar, aber zurückhaltender (z. B. outline).
2. **Geändert:**
   - links Icon + Text „3 ungespeicherte Änderungen“ mit `aria-live="polite"`;
   - Apply wird `btn-primary`;
   - Warn-Rahmen oder -Fläche mit ≥ 3:1 Kontrast;
   - optional ein einmaliger kurzer Puls beim Wechsel (entfällt bei `prefers-reduced-motion`).

   Konvention 11 (nichts deaktivieren) bleibt erfüllt.

**P2 — Aufgabe 2: ein Muster für Kontextaktionen**
3. Einheitlich `[n ausgewählt ×] [Aktion]` in der Bar — Output, LCN, MPTS gleich. Ohne Auswahl ein Hinweis,
   unter `lg` in Kurzfassung statt gar nicht.
4. Layout: links Status + Kontext, rechts Discard/Apply, dazwischen ein Trenner; beim Umbruch Kontext in die
   obere Zeile.
5. Eine Button-Größe für alle Elemente der Bar.

**P3 — Aufräumen**
6. Tönung als bewusste Abweichung in CLAUDE.md §7 festhalten; CSS- und `markDirty`-Kommentar korrigieren.
7. `role="toolbar"` + übersetzter Name.
8. Breakpoints auf Tailwind-Standard (`min-[40rem]` → `sm:`, 64rem-`matchMedia` → `lg:`); `mountActionBar`
   übernimmt Breite/Zentrierung und bietet eine Segment-API (z. B. `addSegment`).
9. Output-Discard (`location.href = location.pathname`) verwirft alle URL-Parameter — gegen §6.4 prüfen.

Optional: Anzahl im Apply-Label („Übernehmen (3)“); bei Apply ohne Änderungen kurz „Keine Änderungen“ melden.

## 6. Offene Fragen für die Vertiefung

- Wie stark soll der geänderte Zustand eskalieren — nur Statuszeile + Apply-Wechsel, oder zusätzlich
  Warnfläche / Puls?
- Apply im Ruhezustand: outline (leiser) oder unverändert primary?
- Gehört die Auswahlzahl in die Bar (Vordergrund) oder an den Ort der Auswahl (Panel-Kopf)? Eine Antwort für alle Seiten.
- Bleibt „Quick settings“ (Output) dauerhaft in der Bar, oder nur kontextabhängig?
- Soll die Bar auf sehr kleinen Bildschirmen im Querformat kompakter werden?
- Maintenance nutzt Apply je Karte statt Bar — bewusst so lassen?
