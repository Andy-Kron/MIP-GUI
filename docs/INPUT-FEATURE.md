# Input-Seite — Funktionsbeschreibung

Grundlage für Nachbau/Design (Claude Design). Quelle: `inputrf.html` + `js/mip.input.js`.

---

## 1. Layout

- Master-Detail: Tuner-Rail (Liste, links) + Detail-Karte (rechts).
- 16 Tuner fix (`Tuner 1`–`Tuner 16`).
- Rail zeigt je Tuner: Pip (Status-Farbe) · Name · Freq/Pol-Kurzwert (rechtsbündig, mono).
- < 36rem: Rail verschwindet, `<select>` übernimmt Tuner-Auswahl (gleiche Daten/Label wie Rail).
- Tuner-Wechsel (Rail-Klick oder Select) verwirft ungespeicherte Formular-Änderungen sofort (kein Confirm-Dialog).
- Detail-Karte gliedert sich in 4 Blöcke, getrennt durch Divider:
  1. Kopf (Name + Input-Signal-Select)
  2. Tuner settings (LNB/Transponder-Parameter)
  3. Signal parameters + Programs (nebeneinander ab 1024px, sonst gestapelt)
  4. Scan-progress-Strip (nur während Scan sichtbar)

---

## 2. Kopfbereich

- Feld: **Input signal** — Select mit 4 Werten: `Off` / `DVB-S/S2/S2X` / `DVB-T/T2` / `DVB-C`.
- Off ist ein vierter Signalwert, kein separates "Enabled"-Flag.
- Status (Pip) und Freq/Pol stehen nur in Rail/Select, nicht nochmal im Detail-Kopf.

---

## 3. Sichtbarkeits-Matrix je Input-Signal

| Feld | Off | DVB-S/S2/S2X | DVB-T/T2 | DVB-C |
|---|---|---|---|---|
| Frequency | ausgeblendet | sichtbar | sichtbar | sichtbar |
| Hint-Text ("automatisch erkannt") | ausgeblendet | ausgeblendet | sichtbar | sichtbar |
| LOF Low/High | ausgeblendet | sichtbar | ausgeblendet | ausgeblendet |
| Switch type (LNB-Mode) | ausgeblendet | sichtbar | ausgeblendet | ausgeblendet |
| LNB voltage | ausgeblendet | sichtbar | ausgeblendet | ausgeblendet |
| SAT-DB lookup | ausgeblendet | sichtbar | ausgeblendet | ausgeblendet |
| Polarization | ausgeblendet | sichtbar | ausgeblendet | ausgeblendet |
| PLS mode/code | ausgeblendet | sichtbar | ausgeblendet | ausgeblendet |
| ISI (Stream ID) | ausgeblendet | nur wenn PLS-Mode ≠ None | ausgeblendet | ausgeblendet |
| PLP ID | ausgeblendet | ausgeblendet | sichtbar | ausgeblendet |
| SAT system (DiSEqC) | ausgeblendet | nur bei bestimmten Switch-Types (s. §4) | ausgeblendet | ausgeblendet |
| User band/frequency (JESS) | ausgeblendet | nur bei Unicable-Modi (s. §4) | ausgeblendet | ausgeblendet |

- Wechsel auf **Off**: Signal-Panel + Programs-Panel werden geleert (Werte bleiben aber im Formular-State erhalten, falls zurückgewechselt wird).
- Wechsel weg von Off auf SAT: löst zusätzlich die LNB-Mode-Kaskade (§4) neu aus.

---

## 4. Switch-type-Kaskade (nur DVB-S/S2/S2X)

Feld **Switch type**: `Legacy (LNB)` / `DiSEqC` / `Unicable 1 (AXING)` / `Unicable 2 (AXING)` / `Unicable 2 (Sky Italia)` / `Unicable (custom)`.

**SAT-system-Feld sichtbar + Anzahl Optionen:**

| Switch type | SAT-system sichtbar | Anzahl |
|---|---|---|
| Legacy (LNB) | nein | – |
| DiSEqC | ja | 4 |
| Unicable 1 (AXING) | ja | 2 |
| Unicable 2 (AXING) | ja | 4 |
| Unicable 2 (Sky Italia) | ja | 4 |
| Unicable (custom) | ja | 4 |

**User band/frequency-Feld sichtbar (nur Unicable-Varianten) + UB-Anzahl:**

| Switch type | UB-Feld sichtbar | Anzahl UB |
|---|---|---|
| Legacy (LNB) | nein | – |
| DiSEqC | nein | – |
| Unicable 1 (AXING) | ja | 8 |
| Unicable 2 (AXING) | ja | 24 |
| Unicable 2 (Sky Italia) | ja | 16 |
| Unicable (custom) | ja | 32 |

**Frequenz-Ableitung bei UB-Wechsel (Feld "UB frequency"):**

- **AXING-Modi** (Unicable 1/2 AXING): Formel `975 + (UB-1) × 50` MHz, Feld **read-only**.
- **Sky Italia**: feste Lookup-Tabelle je UB-Index, Feld **read-only**.
- **Unicable (custom)**: Inverto-Standardtabelle als Vorbefüllung, Feld **editierbar** (andere Multiswitches möglich).
- Wechsel des Switch-Type überschreibt den UB-Wert per Formel/Tabelle sofort (kein manuelles Nachtippen nötig, außer bei custom).

---

## 5. PLS-mode-Abhängigkeit (nur SAT)

- Feld **PLS mode**: `None` / `Root` / `Gold`.
- `None` → **PLS code**-Feld disabled (Wert bleibt erhalten, nur gesperrt).
- `None` → **ISI**-Feld komplett ausgeblendet (ISI ergibt nur mit aktivem PLS-Mode Sinn).
- Root/Gold → PLS code enabled, ISI sichtbar.

---

## 6. Frequenz-Validierung

- Gültigkeitsbereich je Input-Signal:
  - DVB-S/S2/S2X: 5000–18000 MHz (ZF nach LNB-Umsetzung).
  - DVB-T/T2 / DVB-C: 100–1800 MHz.
- Live-Validierung bei jedem Tastendruck (rote Border bei Wert außerhalb Range).
- Programmatische Änderungen (Tuner-Wechsel, Signal-Typ-Wechsel, SAT-DB-Pick) lösen **keine** sichtbare Fehlermarkierung aus, nur Range-Update.
- Bei **Apply**: harte Prüfung — außerhalb Range blockiert den Scan, zeigt Warn-Toast, fokussiert das Feld.

---

## 7. SAT-DB-Lookup (nur SAT)

- Such-Modus-Select: `Program` (Default) / `Transponder`.
- Freitextsuche mit Dropdown-Ergebnisliste, gruppiert nach Satellit.
- Program-Modus: Suche nach Name (Substring) oder SID (Prefix-Match), zweizeilige Ergebnis-Darstellung (Name + Sat/Freq/Pol).
- Transponder-Modus: Suche nach Frequenz oder Transponder-Name, einzeilige Darstellung.
- Ergebnisliste pro Satellit-Gruppe auf 20 Einträge gedeckelt ("+ N more — narrow your search").
- Auswahl eines Treffers befüllt **Frequency** + **Polarization** direkt, validiert sofort neu.
- Clear-Button erscheint sobald Text im Suchfeld steht.
- Datenquelle: `satdb/sat_db_compressed.json`, lazy geladen; Datum der DB steht im Feld-Label.

---

## 8. Signal-parameters-Panel

Zustände (Priorität: scanning > explizite Werte > disabled > gespeicherter Scan > empty):

| Zustand | Auslöser | Darstellung |
|---|---|---|
| Scanning | während Apply-and-scan läuft | Scan-Progress-Strip sichtbar, Panel leer |
| Disabled | Input signal = Off | alle Werte gedimmt "— " |
| Empty | noch nie gescannt / kein Lock | Werte "—", Balken auf 0 |
| OK (live) | direkt nach erfolgreichem Scan | echte Werte + Farbcodierung |
| OK (restored) | gespeicherter Scan aus localStorage beim Laden/Tuner-Wechsel | wie live, aus Cache rekonstruiert |

- Zeilen: Level (dBµV) · CNR (dB) · BER (Mantisse×10^-Exp) · Freq (MHz) · SR (kS/s) · TSID · ONID · TS rate (Mbps).
- Level/CNR/BER je mit Farbbalken + Text-Farbe (success/warning/error) je nach Schwellenwert.

---

## 9. Programs-Panel

- Kopfzeile zeigt Programmanzahl in Klammern.
- Zustände: `scanning` (Hinweistext "Waiting for scan…") · `empty` (Hinweistext "Not scanned") · Liste (Tabelle: Program name · Type · Encryption-Icon).

---

## 10. Rail-/Select-Pip-Farblogik

| Zustand | Pip-Farbe |
|---|---|
| Input signal = Off | grau/neutral (Zeile zusätzlich abgedunkelt) |
| Enabled, kein gespeicherter Scan oder Scan-Fehler | rot (error) |
| Enabled, gespeicherter Scan mit Status "Locked" | grün (success) |
| Enabled, gespeicherter Scan mit Status "Weak signal" | gelb (warning) |

---

## 11. Apply-and-scan-Flow

- Action-Bar-Button heißt **"Apply and scan"** (nicht generisch "Apply").
- **Off-Pfad**: Apply speichert nur die Formular-Werte, kein Scan, Info-Toast "Tuner N disabled".
- **Signal-Pfad**: Apply → Frequenz-Validierung (blockiert bei Fehler) → speichern → Scan startet automatisch.
- Scan-Schritte (sequenziell, mit Verzögerung, nur Anzeige-Text ändert sich): Tuning → Acquiring signal → Reading transport stream → Parsing program list → Matching transponder.
- Scan-Ergebnis:
  - Treffer in SAT-DB (nur DVB-S/S2/S2X unterstützt, andere Typen liefern immer "no signal" — Demo-Limitierung) → Signal- + Programs-Panel befüllt, Success-Toast, Log-Eintrag, Duplikate in SAT-DB werden gefiltert + separat gemeldet.
  - Kein Treffer → Panels geleert, Error-Toast "No signal at X MHz", Rail-Pip auf rot, Log-Eintrag.
- Während des Scans: Action-Buttons (Apply/Discard) disabled.
- Tuner-Wechsel während offener Änderungen verwirft diese ohne Rückfrage.

---

## 12. Action-Bar

- Discard + Apply-and-scan immer klickbar (nie `disabled` je nach Dirty-Status, außer während laufendem Scan).
- Dirty-Status zeigt sich als amberfarbene Outline um die Action-Bar, nicht am Button.
- Discard lädt die zuletzt gespeicherten Werte des aktiven Tuners neu ins Formular.
