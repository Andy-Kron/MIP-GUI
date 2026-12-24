# Offene Punkte aus dem Code-Review

Stand: 2026-12-24, Version 5.03.12. Die Fehler aus dem Review vom Dezember (Schritte 1 und 2, LCN-Verschieben,
kleinere Fehler) sind behoben, siehe [CHANGELOG.md](../CHANGELOG.md). Offen sind die Umbauten der Schritte 3–7 und kleinere Punkte.
Erledigtes löschen; ist alles erledigt, die Datei löschen.

Leitlinie: immer die einfachste Lösung, keine neuen Frameworks.

## Hinweis für die Geräteanbindung (Phase 6)

Testdaten stehen in `js/mip.mock.js`, der Suchlauf eines Tuners in `scanTuner` (`mip.input.js`); nur diese Stellen
werden ersetzt. `BITRATES` in `mip.config.js` bleibt als Ersatzwert, solange die SAT-DB keine Transponderrate liefert.
Daten beim Start einmal laden und im Speicher halten. Nur Speichern, Suchlauf und Neustart werden asynchron.

## Umbau-Schritte

Kein akuter Fehler, die Schritte sind einzeln machbar. Schritte 3 und 4 spätestens vor der Geräteanbindung;
Schritt 7 ist der kleinste und eignet sich zum Einstieg.

### Schritt 3 — Ladephase beim Start

- [ ] `await MipConfig.init()` je Seite, danach liest `load()` nur noch aus dem Speicher und verändert nichts nebenbei.
      Heute liest jede Funktion synchron aus dem `localStorage`; die CAM-Tabelle lädt die Konfiguration je Zeichnen rund 100-mal.
- [ ] `clearScan()` in `MipConfig`; `storeScan` und `renderNoSignal` (`mip.input.js`) löschen die Suchlaufdaten heute selbst.

### Schritt 4 — `mip.api.js` als einzige Stelle mit Mock-Zugriff

- [ ] Kleine Datei mit wenigen Funktionen (z. B. `getDevice(h)`, `getNeighbors()`, `scan()`); alle direkten Zugriffe auf
      `MIP_MOCK` in den übrigen Modulen darauf umstellen.
- [ ] Restliche Demodaten nach `mip.mock.js`: SMARTPortal-Zugang (`mip.config.js`), Lizenzen (`FEATURES`, `mip.shell.js`).
- [ ] Firmware und Modell je Gerät abfragen; heute zeigen alle Geräte die Firmware des Hauptgeräts.
- [ ] Beispiel-PIDs: zwei Listen (`pids`, `camPids`) und zwei Speicherorte (`cam.pidSettings`), dasselbe Programm zeigt je
      Seite andere PIDs. Eine Quelle je Programm.

### Schritt 5 — Exporte vereinheitlichen

- [ ] `buildM3uContent`, `exportLcnCsv`, `exportStreamsCsv` (`mip.shell.js`) auf `outputStreams()` umstellen, damit überall
      dieselbe Regel für „Ausgang an“ gilt; in eine eigene Datei legen.
- [ ] `doExportSnapshot` (`mip.maintenance.js`): über 200 Zeilen mit eigenem HTML, CSS und Farben; Daten, Tabellen und Stil
      trennen, die LCN-Liste ebenfalls aus der gemeinsamen Quelle.

### Schritt 6 — Gemeinsame Helfer

- [ ] Zeilenauswahl mit Shift-Bereich: dreimal gebaut (Processing, LCN, Output), ein Helfer in der Shell.
- [ ] „Alle vergebenen LCN“ wird in `mip.lcn.js` mehrfach gesammelt (Nummerieren, Hinweis, Einfügen), eine Funktion.
- [ ] Tunerfelder (`mip.input.js`): Sichtbarkeit beim Laden und beim Wechsel des Eingangssignals doppelt beschrieben,
      eine Funktion `syncFields(typ, aus)`; dazu die zwei fast gleichen Paare für Select-Füllen und Button-Gruppen.
- [ ] Quellport-Prüfung (`mip.output.js`): dreimal, ein `isValidSrcPort()`.
- [ ] Combined-EIT-Zeile: in `mip.output.js` und `mip.overview.js` getrennt gebaut, Daten einmal aus der Shell.

### Schritt 7 — Toter Code und Tempo

- [ ] Suche in Processing um 150 ms verzögern; jeder Tastendruck zeichnet alles neu (rund 160 ms bei 768 Programmen).
- [ ] `renderConfigTabs` (`mip.shell.js`): Umschalten innerhalb der Seite entfernen, jede Seite hat nur einen Tab.
- [ ] Sektions-Umschaltung in `mip.output.js` für die einzige Sektion entfernen.
- [ ] `lcnResetFilters` (`mip.lcn.js`) ist doppelt definiert, eine Definition löschen.
- [ ] LCN-Sortierung nach SID/TSID/ONID ohne passende Spalten löschen, auch in `VALID_COLS`.
- [ ] Sortable (`mip.lcn.js`) einmal erzeugen statt bei jedem Zeichnen.

## Ohne Schritt

Kleinere Punkte, einzeln machbar.

| Wo | Problem | Lösung |
|---|---|---|
| `mip.output.js` (`pickSptsRow`) | Jeder Auswahlklick zeichnet die ganze Seite neu. | Nur Zeilentönung und Auswahlzeile anpassen. |
| alle Module (`if (window.showToast)`, `if (window.addLog)` u. a., ~110 Stellen) | Schutzabfragen für Helfer, die nach der Ladereihenfolge immer da sind. | Ersatzlos streichen, beim Durchgehen der Dateien. |
