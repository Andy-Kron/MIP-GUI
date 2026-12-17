# Offene Punkte aus dem Code-Review

Stand: 2026-12-17, am Code geprüft (Commit `bc7503f`). Die Schritte 1–6 des Reviews sind erledigt, siehe
[CHANGELOG.md](../CHANGELOG.md). Hier steht nur, was noch offen ist. Erledigtes löschen; ist alles erledigt, die Datei löschen.

Leitlinie: immer die einfachste Lösung, keine neuen Frameworks.

## Schritt 7 – Hardware vorbereiten

Ziel: Für das echte Gerät müssen später nur wenige Stellen ausgetauscht werden. An der Bedienung ändert sich nichts.

| Wo | Problem | Lösung |
|---|---|---|
| `mip.config.js` (`NEIGHBORS`, `BITRATES`, `CAM_DEFAULTS`), `mip.input.js` (`simulateSignal`, `simulateCableTerrestrialSignal`), `mip.maintenance.js` (`doExportSnapshot`, `ciMenusOnce`, CAM-Log), `mip.shell.js` (`FW`), `index.html`, `maintenance.html` (Geräteinfo, Log) | Testdaten sind in Logik und HTML verteilt. Firmware und Seriennummer stehen mehrfach im Code. | Eine Datei `js/mip.mock.js` mit Geräteinfo, Nachbargeräten, CAM, Logs und Suchlauf. Neue Datei ins Deploy-Manifest eintragen. |
| `mip.input.js` (`simulateSignal`, `restoreSigFromScan`) | Das Signalobjekt mischt Messwerte mit Balkenbreiten. Nach dem Neuladen gilt bei DVB-C/T eine andere MER-Skala, und der BER-Balken steht fest auf 16 %. | Nur Messwerte halten, Balken und Farben erst beim Zeichnen berechnen. |
| `mip.input.js` (`doScan`, `finishScan`, `finishCableTerrestrialScan`, `storeScanResult`) | Suchlauf, Simulation, Speichern und Meldungen sind verflochten. | Eine Funktion `scanTuner(h, n)`, die nur das Ergebnis liefert. Später wird nur sie ersetzt. |
| `mip.maintenance.js` (`SLOT_COUNT = 6`), `maintenance.html` (Slot-Auswahl im CAM-Log) | Sechs CI-Slots fest im Code. | `MipConfig.ciSlots(HID)` verwenden. |

Für die spätere Anbindung: Daten beim Start einmal laden und im Speicher halten. Nur Speichern, Suchlauf und Neustart
werden asynchron.

## Schritt 8 – Verarbeitung vereinfachen

Kommt zuletzt, weil es das höchste Risiko hat. Vorher und nachher Speichern, Verwerfen und Reiterwechsel auf „Programme“,
„LCN“ und der Netzwerk-Karte durchspielen (SPTS und MPTS, mehrere Geräte).

| Wo | Problem | Lösung |
|---|---|---|
| `mip.processing.js` (`_snap`, `_snapExt`, `_snapLcnOrder`, `_snapLcnRemote`, `_snapLcn`, `_snapSipsi`; `applyServices`, `applyLcn`) | Sechs Merkstände. Beim Speichern wird der andere Bereich zurückgesetzt und danach wieder eingespielt. | Gespeicherten Stand frisch laden und nur den eigenen Bereich übertragen. Je Bereich ein Merkstand. |
| `mip.processing.js` (`rowFieldDirty`, `changeCountServices`, `changeCountLcn`) | Der Änderungsstatus liest für jedes Programm JSON, mehrfach je Klick. | Merkstand als Objekte halten, Status einmal je Durchlauf berechnen. Ergibt sich aus der Zeile darüber. |
| `mip.processing.js` (`tsp…` und `lcn…`: `ActiveFilterCount`, `ChipRow`, `SyncFilterModal`), `mip.output.js` (`ov…`) | Zähler, Chips, Zurücksetzen und Dialogabgleich der Filter gibt es dreimal. | Je Tabelle eine Filterliste, dazu eine gemeinsame Funktion. |
| `mip.processing.js` (`renderSipsiPanel`) | Festes SI/PSI-Formular als Text in JavaScript. | Als `<template>` ins HTML, wie beim Tuner-Detail. |

## Ohne Schritt

Kleinere Punkte, einzeln machbar.

| Wo | Problem | Lösung |
|---|---|---|
| `mip.shell.js` (`startLogoutTimer`) | Nach festen 10 Minuten lädt die Seite neu, auch während der Eingabe. | Bei Aktivität zurücksetzen oder bis zur API nur anzeigen. |
| `mip.processing.js` (`SAMPLE_PIDS`), `mip.maintenance.js` (`samplePids`, `cam.pidSettings`) | Zwei Listen mit Beispiel-PIDs und zwei Speicherorte. Dasselbe Programm zeigt je Seite andere PIDs. | Eine Quelle je Programm. Passt zu Schritt 7. |
| `mip.output.js` (`pickSptsRow`) | Jeder Auswahlklick zeichnet die ganze Seite neu. | Nur Zeilentönung und Auswahlzeile anpassen. |
| `mip.overview.js` (`storage`-Event) | Auch jeder Log-Eintrag eines anderen Tabs baut die Übersicht neu auf. | Auf `tuner`, `cam`, `config`, `site` beschränken, wie in `mip.shell.js`. |
| `mip.input.js` (Formular laden, Wechsel des Eingangssignals) | Die Sichtbarkeit der Tunerfelder ist zweimal beschrieben. | Eine gemeinsame Funktion `syncFields(typ, aus)`. |
| `mip.maintenance.js` (`doExportSnapshot`) | Der Ausdruck ist eine Funktion mit über 200 Zeilen, eigenem HTML, CSS und eigenen Farben. | Daten, Tabellen und Stil trennen. |
