# Changelog — AXING MIP 16-06 Web UI v5

Neueste Einträge oben. **Pro Session maximal 5 Zeilen: Was · Wo · Warum.**
Keine verworfenen Iterationen, keine Zwischenstände, keine Asset-Version-Bumps —
das steht im `git log`. Der Ist-Zustand steht in [CLAUDE.md](CLAUDE.md), nicht hier.

---

## 2026-12

- **12-28** Input: der Tuner-Filter klappt in der Karte auf statt als Dialog, aktive Filter als Chips, damit er sich wie in Processing bedient (`inputrf.html`, `mip.input.js`).
- **12-28** Gerätefilter (Programs, LCN) als einzelne Buttons in einer Reihe (`mip.shell.js`).
- **12-28** Overview: Gerätetabelle mit Seriennummer statt Eingänge, Ausgänge, Bitrate; Ausgangs-Streams Gerät für Gerät (`mip.overview.js`).
- **12-28** Processing: MPTS-Spalte auch unter `sm`; auf LCN sind Netzwerkkarte und Verarbeitungsmodus ausgeblendet (`mip.processing.js`, `tsprocessing.html`).
- **12-28** Output: Programmliste des Modulators ohne Spalte SID (`mip.output.js`).
- **12-27** UI-Kit 4.0.0 mit Geräteschicht: Breakpoints, Felder, Dialoghöhe, Überschriften, Labels und Flächen kommen aus dem Kit statt aus eigenen Regeln, damit andere Geräte sie mitnutzen; Aussehen unverändert (`input.css`, `axing-ui-kit-device.css`).
- **12-27** CSS an natives daisyUI angeglichen: Statuspunkte und Balken als `status` / `progress`, überflüssige Overrides entfernt, `select` und `file-input` im dunklen Theme nicht mehr wie Textfelder (`input.css`, JS-Module).
- **12-27** LNB-Spannung, Polarisation und Netzwerk-ID als normale Buttons, „Keine Zuweisung“ als Outline: kein Secondary mehr (`inputrf.html`, `tsprocessing.html`, `mip.processing.js`).
- **12-27** Dunkles Theme: grüner und blauer Statustext heller, weil der Kontrast nach APCA zu niedrig war (Kit 3.3.2).
- **12-27** Passwort ändern: der rote Fehlerrand erscheint wieder, eigene Prüfung statt Browser-Hinweis (`mip.maintenance.js`).
- **12-24** Output (SPTS): Filter ebenfalls als aufklappbarer Bereich statt Leiste und Modal, Programmsuche im aufgeklappten Bereich; Panel-Helfer `window.filterPanel` in `mip.shell.js`, alte Toolbar-/Modal-Helfer entfernt; Tabellenkopf wie in Programme hinterlegt.
- **12-24** Programs: ein Button „Filter“ klappt alle Filter in der Karte auf und ersetzt Tuner-Chips, Filterleiste und Filter-Modal; aktive Filter bleiben als Chips sichtbar; LCN ebenso, ohne Filter-Modal; die Programmsuche liegt auf allen drei Tabellen im Filterbereich (`mip.processing.js`, `mip.lcn.js`, `tsprocessing.html`).
- **12-24** Processing: damit sich die Programmtabelle abhebt, ist ihr Kopf (auch LCN) hinterlegt und der Verarbeitungsmodus eine eigene Karte unter „Transport Streams and Network“; beide Karten haben denselben Fuß (Discard / Apply, Linie bei Änderungen) und dasselbe Feldraster (`tsprocessing.html`, `mip.processing.js`, `input.css`).
- **12-24** Kleinere Fehler: EIT-/SDT-PID nur noch Standardwert oder 32–8190 (0 ist für die PAT reserviert), Frequenzen mit zwei Nachkommastellen (z. B. 306,25 MHz), Firmware- und Lizenz-Upload melden sich in der Demo; IP-Auslastung in der Wartung bezieht sich auf 900 Mbps wie die Warnung (`mip.processing/input/maintenance.js`). Toter Code gelöscht (Phasen-Umschaltung, Sektionen im Output, LCN-Sortierungen); die Programmsuche zeichnet erst nach einer Tipp-Pause neu. M3U, CSV und Ausdruck liegen in `mip.export.js` und nutzen dieselbe Regel für „Ausgang an“ wie die Oberfläche. Doppelte Logik (Zeilenauswahl, vergebene LCN, Tunerfelder, Quellport, Combined EIT) läuft über gemeinsame Helfer; eine eigene UB-Frequenz bleibt beim Aus- und Einschalten des Tuners erhalten.
- **12-24** LCN: „Einfügen und verschieben“ und Ziehen überspringen gesperrte Signal-LCNs, statt neue Duplikate zu erzeugen (`mip.lcn.js`).
- **12-24** Anzeigen korrigiert: doppelte LCN auch bei Filter markiert, doppelte SID am selben Modulator abgelehnt, MER-Schwellen je Standard, fehlende Messwerte als „—“, „Log löschen“ leert die Logs wirklich (`mip.lcn/processing/shell/input/maintenance.js`).
- **12-24** Datenfehler behoben: „Apply and scan“ behält den Tuner-Modus; die SAT-DB-Auswahl speichert den Satelliten (`sat`), damit der Suchlauf nicht den eines anderen trifft (`mip.input.js`).
- **12-24** Import prüft die Datei vor dem Löschen und stellt bei Schreibfehlern den alten Stand wieder her; die Warnung vor fremden Änderungen greift wieder; CBR-Rate nur über 0 (`mip.config.js`, `mip.maintenance.js`, `mip.output.js`).
- **12-24** Header-Navigation: inaktive Buttons mit `base-100`-Fläche, damit sie wie die Config-Phasen aussehen (`mip.shell.js`).
- **12-24** Processing (MPTS): ab `xl` erklärt ein gedämpfter Hinweis neben „Select all visible“ das Anklicken, solange nichts gewählt ist (`tsprocessing.html`, `mip.processing.js`).
- **12-24** UI-Kit 3.3.1: die aktive Config-Phase hat das reine Primary wie die Hauptnavigation, nicht mehr abgedunkelt (`css/axing-ui-kit.css`).
- **12-24** Discard / Apply in den klebenden Füßen ab `md` als `btn-lg`, damit die Haupt-Aktionen hervortreten (`inputrf.html`, `outputip.html`, `tsprocessing.html`).
- **12-23** Eine Version für die ganze Oberfläche (`v5.03.01`): angezeigte Firmware und `?v=` aller Assets, hochgezählt mit `npm run bump`, damit der geladene Stand erkennbar ist (`mip.version.js`, `tools/bump.mjs`).
- **12-23** Ausgang: MPTS steht über SPTS; SPTS-Detail als Badge-Reihe mit Processing-Link; Ausgabemodus in Quick settings und MPTS-Detail als Primary-Join (`outputip.html`, `mip.output.js`).
- **12-23** Overview: in „Output streams“ Device als erste Spalte, SID entfernt; „Devices“ mit Ausgangstyp als Badge, SPTS-Ausgänge und Stream-Zähler nur als Anzahl (keine feste Obergrenze), ohne Summenzeile (`mip.overview.js`).
- **12-23** Tuner-Modi wie am Gerät: LCN aus dem Signal und gesperrt, „Alle übernehmen“ mit PID-Bearbeitung, Transmodulator sperrt auch CAM (`mip.config/lcn/processing.js`).
- **12-23** PID-Dialog nach Anleitung: „PID ein/aus“ als Join, automatisches Remapping sichtbar, Sperren nicht bei PMT; Lizenz „PID filtering“ aktiv.
- **12-22** Off/On, LNB-Spannung, Polarisation, Ausgabemodus und TS-Typ als Button-Joins (gewählt gefüllt); Suchlauf abbrechbar; SAT-DB sucht zuerst nach Programm.
- **12-22** Output Quick settings: Zieladresse mit Maske, automatischen Punkten und rotem Rahmen bei Fehlern, damit das aktuelle Oktett erkennbar ist (`mip.output.js`).
- **12-22** Kleinigkeiten: „Abbrechen“ im Zuweisungs-Popover, Seitentext am Ausgang (MPTS).
- **12-21** Eingang und MPTS-Detail: drei Spalten ab 37,5 rem, vier ab 49,5 rem, weil dem maximierten Edge bei 1280 px 8 px fehlen (`input.css`).
- **12-21** Processing: gesperrte Zeilen im Tuner-Modus zeigen das auch (M-Button abgeblendet, Verbots-Cursor, Modus als Tooltip und Toast) (`mip.processing.js`).
- **12-21** Der Suchlauf berechnet die Transponder-Bitrate aus SR, Modulation und FEC (DVB-S/S2); bei Transmodulator ist sie die Bitrate des Modulators, damit die Anzeigen realistisch sind (`mip.input.js`, `mip.shell.js`, `mip.processing.js`, `mip.output.js`).
- **12-21** Processing: MPTS-Kacheln mit Alias zweizeilig, Zahl und Bitrate leichter, Zeilenhöhe 1.2; Tuner-Modus als Pip oben rechts an Tuner-Chip und Kachel; M-Blöcke in Kachel, Tabelle und Popover gleich 40 px breit (`mip.processing.js`, `input.css`, Hilfe).
- **12-21** Output MPTS-Detail: IP und Port als eigene Felder, Spalten-Umbrüche nach Kartenbreite wie Input, Alias 14 px; die aufgeklappte Zeile passt sich beim Größenändern an (`outputip.html`, `input.css`, `mip.output.js`).
- **12-21** Processing: MPTS-Filter 2 rem breiter, damit „Nicht zugewiesen“ passt (`mip.processing.js`).
- **12-21** Overview: Karte „Geräte“ (Status, SW, Ausgangstyp, Ein-/Ausgänge, Bitrate) mit Befunden je Fehlerart; dieselbe Prüfung speist den Header-Pip (`mip.shell.js`, `mip.overview.js`, `index.html`).
- **12-21** Gleiche Transponder in der Tuner-Tabelle markiert wie doppelte Ziele; Vergleich nun mit Satellit hinter Schalter und ISI/PLP, auch im Input-Filter (`mip.overview.js`, `mip.input.js`).
- **12-21** Spalte „System“ aus Tuner-Tabelle und PDF-Snapshot entfernt (`mip.overview.js`, `mip.maintenance.js`).
- **12-21** Seitenleiste: „Maintenance“ nicht mehr einklappbar, damit die Areas auf jeder Seite sichtbar bleiben; Area-Menü auf Maintenance `menu-sm` passend zu seinem Button (`mip.shell.js`, `maintenance.html`).
- **12-21** 36-px-Override entfernt: Normalgröße ist wieder daisyUI-Standard 40 px; User-Menü-Button im Header `text-sm` (`input.css`, `mip.shell.js`).
- **12-21** Alle Controls auf `-sm` (außer Navigation und Discard/Apply), Header-Menüs `menu-sm` mit 16-px-Icons, Modal-/Kartentexte `text-sm`, Seitenbeschreibung `max-w-prose` (`input.css`, `mip.shell.js`, HTMLs).
- **12-21** Processing: Filterleiste immer sichtbar, Filter-Button wie LCN, „Auswahl“/„LCN“ länger sichtbar; Output: Ausgang/Duplikate als Popover-Selects, Zähler als Badge (`mip.processing/lcn/output/shell.js`).
- **12-21** Input-Detail-Raster 2/3/4 Spalten, Signal-Parameter ab 30 rem; Verarbeitungsmodus und SI/PSI-Raster per Container Query (`input.css`, `inputrf.html`, `tsprocessing.html`, `mip.processing.js`).
- **12-21** Maintenance: Konfigurationsdatei einspaltig, Log-Level als unabhängige Toggles, CI-Menü so breit wie das Select, Download-Buttons `btn-soft`; Step-Nav als Outline (`maintenance.html`, `mip.maintenance.js`, `mip.shell.js`).
- **12-20** Output Quick settings: Platzhalter `*` in „Destination IP“ lässt ein Oktett je Ausgang unverändert (z. B. `*.40.*.*`: 239.1.1.x → 239.40.1.x) (`mip.output.js`, `outputip.html`, `de.json`).

- **12-20** Input: Filter „Gleicher Transponder“ im Tuner-Filter-Dialog (Frequenz + Polarisation von einem anderen Tuner genutzt, über alle Geräte) (`mip.input.js`, `inputrf.html`, `de.json`).

- **12-20** Maintenance → CAM: Tab-Leiste bündig an der Karte (kein Abstand, aktiver Tab verschmilzt mit dem Rahmen) wie auf Processing (`maintenance.html`).

- **12-20** Aktive Filter (Select, Toggle-Buttons gefüllt `btn-info`, Chips, Suchfeld, Geräteleiste, Aktiv-Filter-Streifen, Zähler als Soft-Info-Badge, Filter-Button bei versteckten Filtern) von Warning auf Info; Amber bleibt für Duplikate, Ungespeichertes, Toasts (`input.css`, `mip.shell/processing/input/output.js`, HTMLs).

- **12-19** UI-Feinschliff: Kartenabstand `gap-8` (Overview, Maintenance), Filter-Buttons und Zahnrad/Plus neutral, Umschalter nach Wirkung (Gerätezustand = Secondary, Rest `btn-active`), TS-Typ als Join, Advanced settings in `-sm` (CLAUDE.md §9.27).
- **12-19** Processing: Auswahlzeile mit klickbarem Badge (leert die Auswahl) und „Unassign“ (Bestätigung ab zwei Programmen, rot), „Assign T >> M“; Rail ohne Zähler und Buttons; Filter-Button zeigt die offene Werkzeugzeile (`mip.processing.js`, `tsprocessing.html`).
- **12-19** Maintenance: ein Areawechsel verwirft ungespeicherte Kartenänderungen (`resetUnsavedForms`, `mip.maintenance.js`); Gerät-Formular lädt frisch statt aus dem Stand beim Seitenstart. Warum: der gewählte TS-Typ blieb stehen, obwohl nichts gespeichert war.
- **12-19** Code-Review umgesetzt (Schritte 1–8, Rest in `docs/REVIEW_OFFEN.md`): Geräteinfo, CI-Slots und Tuner-Kürzel folgen dem Gerätetyp; CAM, Geräte-Filter und Modulator-IDs über `MipConfig`. Warum: weniger doppelter Code, MIP 8-00 korrekt.
- **12-19** Testdaten in `js/mip.mock.js`, Suchlauf in `scanTuner` (`mip.input.js`); Signalbalken aus Messwerten berechnet (MER-Skala DVB-C/T korrekt). Warum: Phase 6 ersetzt nur diese Stellen.
- **12-19** Verarbeitung: ein Merkstand je Bereich (`BASE`), LCN-Reiter in `js/mip.lcn.js`, Filter von Programme/LCN/Output über `filterSet` (`mip.shell.js`), SI/PSI-Formular als `<template>` (`tsprocessing.html`). Warum: `mip.processing.js` von 4100 auf 2400 Zeilen, Verhalten unverändert.
- **12-19** Gerätekürzel: überall „D-1“ in allen Sprachen (`headendTag` ohne `t()`, Schlüssel „D“ aus `de.json`, `help-de.html`). Warum: Log-Texte speichern das Kürzel, ein Sprachwechsel mischte „G-2“ und „D-2“.
- **12-19** Overview, Input, Output, Processing: Geräte-Filter als Geräteleiste (`renderHeadendTabs`, dieselben Tabs wie Maintenance plus Tab „All devices“, Wechsel ohne Neuladen) statt Select bzw. Dialog-Filter (`mip.shell.js`, `mip.overview.js`, `mip.input.js`, `mip.output.js`). Warum: einheitliche Geräte-Navigation.
- **12-19** Maintenance: Geräteauswahl als `tabs-box`-Leiste (`renderHeadendTabs`, volle Inhaltsbreite, Typ + IP je Tab, aktiv Primary, bei Platzmangel horizontal scrollend) über Area-Spalte und Inhalt statt Select im Detailbereich (`mip.shell.js`, `mip.maintenance.js`, `maintenance.html`, `input.css`). Warum: zentral, übersichtlicher; die Area-Liste folgt dem Gerät.
- **12-19** Output (SPTS): Spalte „LCN“ (ab `lg`) mit Sortierung (`mip.output.js`), nur sichtbar, wenn mindestens ein Programm eine LCN hat; Programme ohne LCN stehen unten nach Name. Reine Ansicht, nichts gespeichert; Processing unverändert.
- **12-19** Sitzungs-Timer (`mip.shell.js`, `mip.config.js`, `de.json`): Ziel in `localStorage`, Warn-Dialog bei 60 s („Eingeloggt bleiben“), bei 0 nicht schließbarer „Ausgeloggt“-Dialog mit „Anmelden“ und „Ausgeloggt“ im Header; Speichern verlängert, Tippen nicht; Test-Haken `?logout=<s>`. Warum: Nutzer arbeiteten ausgeloggt weiter und merkten es erst beim Speichern.
- **12-19** Verarbeitung: Tuner-Modus als `tuners[n].mode` mit drei Werten „Default | Include all | Transmodulator“ (ersetzt `transparent`; `mip.config.js`, `mip.processing.js`, `de.json`, Hilfe). Include all legt alle Programme des Tuners auf Mn, baut die Tabellen neu auf, sperrt Zuweisung und PID-Mapping; Transmodulator wie bisher „Transparent“. LCN aus dem Signal: offen.
- **12-19** Abstände (CLAUDE.md §9.26 „Nähe“): Zeilen der Tabellenkarten `px-4 py-3` auf Programs, LCN und Output SPTS, Aktiv-Filter-Streifen `px-4`; MPTS-Panel 16 px seitlich, 8 px zwischen den Chips. Warum: einheitlicher Rhythmus, Gruppen enger als ihr Rand.
- **12-19** Verarbeitung: Verarbeitungsmodus je Tuner (Collapse über den Tuner-Chips, „Standard | Transparent“; `tuners[n].transparent`, `mip.processing.js`, `mip.config.js`). Transparent reicht SDT, EIT, PIDs und SSU unverändert an Mn; Programme sind dort nicht zuweisbar oder bearbeitbar, CAM, LCN, TSID/ONID/NIT bleiben bearbeitbar. Warum: Spezialfall (ca. 5 %), ohne die Auswahlleiste zu belasten.
- **12-19** Verarbeitung: Tuner-Wechsel löscht die Auswahl im Remux-Modus; in Cross Multiplex bleibt sie, und das Modulator-Panel weist die ganze Auswahl zu, auch wenn der Filter sie ausblendet (`selectedRows`). Warum: Modulatoren waren nach dem Wechsel auf Tuner 2 alle abgedunkelt.
- **12-19** Werkzeugleiste der Programme ab `md` per Filter-Button einblendbar; MPTS-Select heißt „M“ statt „MPTS“.
- **12-19** Verarbeitung (`mip.processing.js`, `tsprocessing.html`): Tuner-Filter als eigene Chip-Zeile (Alle, T1–T8, T9–T16, gleich breit; unter `sm` Popover-Button); der Button „Filter“ sitzt rechts daneben und blendet ab `lg` die Werkzeugzeile (Suche + Filter) ein, darunter öffnet er das Modal. MPTS-Panel ab `lg`, Typ/Verschlüsselung ab `xl`.
- **12-19** Breakpoints (`input.css`, `matchMedia` in den JS-Modulen): alle ab 1000 px 8 px tiefer (`lg` 63,5 rem, `xl` 79,5 rem, `2xl` 95,5 rem, Push-Sidebar 109,5 rem). Warum: maximierter Edge zieht 8 px Fensterrahmen ab, ein 1280er-Notebook bekam sonst nie `xl`.
- **12-18** Netzwerk-Modus (`mip.processing.js`): Zuweisungen folgen nur dem gespeicherten Modus; die Netzwerk-Karte zeigt Änderungen mit einem Punkt an „Speichern“. Warum: Cross-Multiplex wirkte schon vor dem Speichern.
- **12-18** MPTS-Auswahl: zugewiesene Kachel mit Rahmen, mögliche Ziele 100 %, gesperrte 30 %; im Filter alle Chips 100 %, Auswahl mit Amber-Rahmen. Warum: im Dark Mode kaum unterscheidbar.
- **12-18** Programmtabelle: Tuner ab `sm`, CAM erst ab `md`; MPTS-Buttons mit Schriftgewicht 500; Tuner-Filter „Polarisation“ ausgeschrieben.
- **12-18** Abstände: Trennlinie über den Schritt-Buttons; 2 rem neben der Wartungs-Menüspalte, 3 rem unter der Netzwerk-Karte, mehr Luft über der SAT-DB-Suche.
- **12-17** Seitenleiste (`axing.js`, `input.css`): feste Spalte erst ab 110 rem (1760 px) am linken Fensterrand, darunter immer Overlay; der Inhalt behält 80 rem und steht mittig. Warum: die Spalte ab 1280 px schmälerte die MPTS-Verarbeitung und schob die Schritte aus der Mitte. Overlay beginnt wieder genau unter der Kopfzeile (`lg:top-20`).
- **12-17** Schließen-Buttons einheitlich (CLAUDE.md §9.25): Dialoge, die speichern, haben „Abbrechen“ statt „Schließen“ und kein ✕ (Programm-Details, Schnelleinstellungen, Erweiterte Einstellungen); Details-, Filter- und Optionen-Dialoge „Schließen“ als Standard-Button statt Primary („Fertig“ entfällt); ✕ überall 32 px mit 16-px-Icon. Warum: Primary nur, wo etwas gespeichert wird.
- **12-17** LCN (`mip.processing.js`, `mip.config.js`): Programme lassen sich per Papierkorb (mit Rückfrage) aus der Liste nehmen und über „+“ → „Programm hinzufügen“ wieder holen; entfernte Programme merkt sich `lcnRemoved`. Fehlt ein Programm (Tuner aus, Gerät entfernt), bleibt die Zeile als „Nicht verfügbar“ mit Nummer stehen (`lcnKept`) und bekommt sie zurück, wenn das Programm wiederkommt. Neuer Filter „Nicht verfügbar“. M3U unverändert: alle aktiven Streams, LCN sortiert nur.
- **12-17** Kopfzeile 8 rem hoch, ab `lg` 5 rem (einzeilig); Auswahl-Zähler bei LCN und Ausgang als Info-Badge; Zähler in der Verarbeitung ohne Mono-Schrift; Tabs Programme/LCN mit 2 rem Innenabstand.
- **12-17** Verarbeitung und Ausgang: Buttons der Auswahlzeilen („Tuner - MPTS zuweisen“, „MPTS“, „Auswahl nummerieren…“, „Schnelleinstellungen“) in Normalgröße statt klein.
- **12-17** Eingang und Ausgang: „Verwerfen“ setzt im Detail von Tuner und MPTS-Ausgang nur die Werte zurück, die Karte bleibt offen (`mip.input.js`, `mip.output.js`). Warum: das Schließen war missverständlich.
- **12-17** Schrift (`input.css`): Titel einheitlich 28 / 18 / 16 px, alle 600; Label über dem Feld 14 px / 500, Label bei Checkbox, Radio und Toggle 16 px / 400 (`-sm` 14 px); Untertitel der Wartungskarten 16 px statt 14 px. Warum: viele 600er wirkten schwer.
- **12-17** Eingang, Tuner-Detail (`inputrf.html`, `mip.input.js`): Off / On als Buttons statt Checkbox „Enabled“, Signaltyp als Select „DVB-Standard“; beide im Feldraster der Tuner-Einstellungen.
- **12-17** Eingang, Tuner-Einstellungen: neue Reihenfolge LNB-Spannung · LOF · Switch-Typ (mit SAT-System und User-Band) · ISI · PLS, ISI und PLS stets zusammen in eigener Zeile. SAT-DB-Suche höchstens zwei Spalten breit; zwei Spalten ab 32 rem, drei ab 51 rem Kartenbreite.
- **12-17** Ausgang, Quick settings: ein gemeinsamer Dialog für MPTS und SPTS (`outputip.html`, `openBatch` in `mip.output.js`) statt zwei fast gleicher. Ungültige IP oder Port werden rot und blockieren (bisher still ignoriert); ein Programm ohne Port bekommt in der Vorschau nicht mehr 1234 angezeigt.
- **12-17** Gemeinsame Regeln statt Kopien (`outputStreams`/`destCounts`/`confirmDiscard` in `mip.shell.js`, `loadScan`/`runId` in `mip.config.js`): Geräteinfo und Dokumentation zeigen dieselbe Ausgangsrate wie die Übersicht (bisher die Nutzlast); ein Ausgang ohne Port gilt überall als aus und nie als doppelt; der Filter „Doppelt: Adresse“ und die Quick settings beachten SPTS und MPTS gemeinsam.
- **12-17** Toter Code entfernt: ungenutzte Funktionen und Optionen (u. a. `mountActionBar`, `renderSearchInput`, Teile von `renderTabs`/`renderCapacityBar`), doppelte Drawer-Steuerung in `axing.js`, CSS-Klassen und 60 Texte in `lang/de.json`. Keine sichtbare Änderung.
- **12-17** Geschwindigkeit: Typ, Name und IP je Gerät (`mip.config.js`) und die CI-Slots (`mip.processing.js`) bleiben im Speicher, statt pro Tabellenzeile neu gelesen zu werden. Suche mit 1280 Programmen: rund 1,8 s → 0,4 s.
- **12-17** Eingaben: „Speichern“ prüft Netzwerk, SNMP, SAP, Tuner-Werte, Network ID, TSID/ONID und PIDs, markiert falsche Felder rot und speichert dann nicht (`checkFields` in `mip.shell.js`). Wartung: jede Karte speichert nur ihre eigenen Felder, beim Verlassen mit offenen Änderungen wird gefragt.
- **12-17** LCN endet überall bei 999; Ziehen ist bei Filter oder Suche gesperrt (ergab doppelte Nummern). Ohne SAT-Datenbank endet der Suchlauf mit Meldung statt zu hängen; CSV mit Sonderzeichen in Namen korrigiert.
- **12-17** Wartung (`mip.maintenance.js`): „Gerät“ und „Netzwerk“ laden vor dem Speichern frisch. Warum: sie überschrieben sich gegenseitig mit alten Werten.
- **12-17** Verarbeitung: „Unreferenced PIDs“ werden gespeichert; manuelle TSID/ONID kommen im Export an; die Netzwerk-Werte (Network ID, TSID/ONID) überstehen ein Speichern im SPTS-Modus.
- **12-17** Geräte (`mip.config.js`): der Typ wird beim Hinzufügen gespeichert statt aus der IP abgeleitet. Warum: eine IP-Änderung machte aus einem 8-00 ein 16-06 oder löschte Tuner 9–16.
- **12-17** Verarbeitung (`mip.processing.js`): „Erweiterte Einstellungen“ ohne Speichern schließen behält die EIT-Werte (fielen auf Standard zurück); „Verwerfen“ der Netzwerk-Karte setzt auch Zuweisungen zurück, die im Remux-Modus nicht erlaubt sind.
- **12-17** Verarbeitung (MPTS): Klick auf den Modulator eines anderen Geräts behält die Auswahl; „Tuner - MPTS zuweisen“ und Aufheben ist keine Änderung mehr; die Auswahl-Tönung verschwindet nicht mehr nach 3 s.
- **12-17** Eingang (`mip.input.js`): bei aktivem Filter folgt die Tuner-Liste dem Suchlauf-Ergebnis. Warum: Zeilen reagierten sonst nicht mehr auf Klicks.
- **12-17** Wartung → Log: Auswahl „Quelle“ entfernt, sie hatte keine Wirkung (es gibt nur ein gemeinsames Log). Titel „SAT-Datenbank“ wieder übersetzt; Hilfe EN: „Manage devices“.
- **12-17** LCN: Gerätefilter in Leiste (Popover) und Dialog als Buttons mit Gerätetyp und IP, wie bei den Programmen.
- **12-17** Geräte-Kürzel heißt G-1 (EN D-1) statt KS-1 / HE-1. Warum: die Oberfläche spricht durchgängig von „Gerät“ / „Device“.
- **12-17** Verarbeitung: bei 1280 px stehen die Filter einzeln in der Leiste (etwas schmaler, früher umgeschaltet).
- **12-17** Verarbeitung, Filter-Dialog und -Leiste (Popover): Geräte als Buttons (Gerätetyp + IP) und „Alle Geräte“ statt Auswahlliste.
- **12-17** Verarbeitung (MPTS): das MPTS-Panel zeigt die Modulatoren aller Geräte der Tabelle, je Gerät ein Block; eigene Geräteauswahl im Panel entfällt.
- **12-17** Eingang, Filter: Geräte als Buttons mit Gerätetyp und IP (dazu „Alle Geräte“) statt Auswahlliste.
- **12-17** Kopfzeile: „Geräte verwalten“ mit Server-Symbol statt Zahnrad; „Ausloggen“ in normaler Button-Größe.
- **12-17** Programmlisten: „TV“ in normaler Textfarbe, nur Radio und Daten sind farbig.
- **12-17** Fußleisten mit ungespeicherten Änderungen: nur noch eine gelbe Linie oben statt Rahmen ringsum (rechts wirkte er schief).
- **12-17** Eingang: Eingangssignal als Button-Gruppe „DVB | S/S2/S2X | T/T2 | C“ statt Auswahlliste. Warum: alle Arten sichtbar, ein Klick.
- **12-17** Eingang: SAT-DB-Suche startet mit „Transponder“ statt „Programm“.
- **12-17** Eingang: kleiner Schalter „Frequenz und Polarisation manuell eingeben“ – sonst SAT-DB-Suche statt der zwei Felder; Stellung wird gemerkt. Warum: beides zugleich war überladen.
- **12-17** Programme (MPTS): Netzwerk-Karte mit eigenem „Verwerfen“ / „Speichern“ (rechts), „Erweiterte Einstellungen“ links; Programme und SI/PSI werden getrennt gespeichert.
- **12-17** Programme (MPTS): „Eigenem M zuweisen“ heißt „Tuner - MPTS zuweisen“, mit erklärendem Tooltip (alter Text war missverständlich).
- **12-17** Programme (MPTS): „Keine Zuweisung“ bei einem nicht zugewiesenen Programm zeigt keine Änderung mehr an.
- **12-17** System- und CAM-Log: „Leeren“ heißt jetzt „Löschen“ (Button, Rückfrage, Hilfe).
- **12-17** Hilfe (DE/EN): alle Kapitel neu geschrieben – kurz, Stichpunkte, ohne Fachjargon, auf dem heutigen Stand.
- **12-17** Hilfe „Oberfläche — Grundlagen“ (DE/EN): gekürzt, Stichpunkte, ohne Fachjargon, veraltete Angaben (Action-Bar, Gerätetyp im Kopf) korrigiert.
- **12-17** Klick auf das Logo im Header führt zur Übersicht.
- **12-17** Angezeigte Firmware-Version 5.02 (Fußzeile, Übersicht, Geräteinfo, Ausdruck, Demo-Log).
- **12-17** Ausgang: Badge hinter dem Titel zeigt den Ausgangstyp (SPTS/MPTS), bei gemischten Geräten beide.
- **12-17** UI-Kit 3.3.0: gedrückte Buttons in Umschalt-Gruppen sind im Dark Mode deutlich heller (Regel jetzt im Kit); deaktivierte farbige Outline-Buttons sind gedämpft (Kit 3.2.1).
- **12-17** Wartung → Log: Quelle und Stufe als Button-Gruppen statt Selects.
- **12-17** Wartung: Konfiguration „löschen“ heißt jetzt auch im Bestätigungs-Button „Löschen“ (EN „Delete“); Bestätigungsdialoge zeigen „Abbrechen“ statt „Cancel“.
- **12-16** Dialoge „Schnelleinstellungen“ (Ausgang) und „Externes Programm“: kein Feld beim Öffnen vorausgewählt (Handy-Tastatur bleibt zu).
- **12-16** LCN (`mip.processing.js`): LCN-Status-Filter als Button-Popover statt Select, wie Tuner/MPTS/CAM.
- **12-16** Alle Dialoge (`input.css`): höchstens 95 % der Bildschirmhöhe, darüber scrollt der Inhalt.
- **12-16** Programme (`mip.processing.js`, `mip.shell.js`): Tuner-, MPTS- und CAM-Filter als Button-Raster (Popover in der Leiste, direkt im Filter-Dialog) statt Select; auf einen Blick wählbar.
- **12-16** Eingang (`inputrf.html`, `mip.input.js`): Filter der Tuner-Liste (Gerät, Tuner, Frequenz, Pol., Status) im Dialog hinter dem Button in der Kartenüberschrift, Zeile „x von y Tunern“ nur bei aktivem Filter. Warum: selten gebraucht.
- **12-16** Programmlisten Tuner und MPTS-Ausgang: Spalte „Verschl.“ mit Text FTA/CA statt Schloss, wie in Verarbeitung.
- **12-16** Ausgang, Übersicht, Wartung: alle Warndreiecke entfernt; Abweichungen zeigen nur noch Warnfarbe und Tooltip.
- **12-16** Signalzustände (`mip.input.js`, `mip.shell.js`, `mip.overview.js`, `mip.maintenance.js`): nur noch Locked / Not locked / Off, „Weak signal“ entfällt. Schwacher Empfang bleibt an den Messwerten und im Log.
- **12-16** Eingang (`mip.input.js`, `inputrf.html`, `input.css`): Spalten der Tuner-Liste sortierbar (dreistufig, Status nach Dringlichkeit). Hilfe und `CLAUDE.md` nachgezogen.
- **12-16** Programme (`mip.processing.js`): CAM-Spalte nicht mehr sortierbar, der CAM-Filter ist nützlicher. Hilfe und `CLAUDE.md` nachgezogen.
- **12-16** Programs, LCN, Ausgang (`mip.shell.js`, `mip.processing.js`, `mip.output.js`): `patchRows` gleicht die vorhandenen Zeilen an, statt die Tabelle neu zu bauen. Warum: iOS Safari sprang nach oben (S46), auch mit `min-height`.
- **12-16** Wartung (`maintenance.html`, `mip.shell.js`, `input.css`): unter `lg` eine klebende Leiste „Wartung: …“ mit zweispaltigem Menü statt Karte (Navigation war nicht als solche erkennbar); ab `lg` Area-Spalte wie die Seitenleiste; 1,5 rem zwischen Trennlinie und Inhalt. Doku und Fallen S47/S48.
- **12-16** Ausgang MPTS (`mip.output.js`, `outputip.html`, `input.css`): Liste `M1`–`M16` als reine Anzeige (unter `sm` `IP:Port` als zweite Zeile), „Zieladresse IP : Port“ verbunden, Liste so breit wie die Tuner-Liste, Tuner-Detail bis drei Spalten, Schnelleinstellungen passen aufs Handy, Modus als Button-Join, „Rate (Mbps)“ verbunden, Programmtabelle seitlich scrollbar (unter `lg` zehn Zeilen). Speichern je Ausgang, Quick Settings sofort.
- **12-16** Doppeltes Ziel (Ausgang MPTS und Übersicht) nur bei gleicher IP **und** Port, in der Übersicht nur eingeschaltete Ausgänge; SPTS-Discard lädt die Seite nicht mehr neu. Übersicht zeigt bei MPTS die Ausgangsrate statt der Nutzlast (gemeinsame Berechnung `mip.shell.js`). Hilfe DE/EN und `CLAUDE.md`.
- **12-16** Filterleiste Output (`mip.output.js`, `outputip.html`, `mip.shell.js`, `lang/de.json`): Filter direkt in der Toolbar (ab 69 rem Kartenbreite, sonst Button + Modal) als „Ausgang: Ohne Adresse/Aus/UDP/RTP“, „Doppelt: Name/Adresse“ und Typ; Tuner-Filter entfernt, Tuner steht im Programm-Detail. `renderBarFilters` liegt jetzt gemeinsam in `mip.shell.js`. Hilfe DE/EN und `CLAUDE.md` nachgezogen.
- **12-16** Doku: `docs/IOS_TEST.md` (Test am iPhone im Netz, Messen am Gerät) und Falle S46 (Scroll-Sprung in iOS Safari).
- **12-16** Processing auf iOS (`mip.processing.js`): Aufklappen, Anhaken, Auswahl und CAM ändern nur noch die betroffenen Zeilen; wo die Tabelle neu gebaut wird, hält der Wrapper seine Höhe. Warum: iOS Safari sprang beim Neuaufbau nach oben (am iPhone gemessen).
- **12-16** Filterleiste Programme/LCN (`mip.processing.js`, `tsprocessing.html`): Umschalten zwischen Filter-Button und Selects per Container-Query auf der Tabellenkarte (58 rem, mit Device-Select 66 rem, in Programme und LCN gleich; Suche mind. 12 rem) statt Viewport-`lg`. Warum: offene Seitenleiste und MPTS-Panel verengen die Karte, die Filter brachen um.
- **12-16** MPTS-Auswahl (`mip.config.js`, `mip.processing.js`): Beim Laden gilt in MPTS eine Zuweisung als Auswahl (`select = 1`); ein veraltetes `select = 0` nach einem Moduswechsel ließ ein zugewiesenes Programm in LCN als „inaktiv“ (Warnfarbe) und aus der Bitrate fallen. LCN-Filter „Nicht im Ausgang“ erfasst jetzt genau die warnfarbenen Einträge (plus SPTS mit Ausgang aus).
- **12-16** LCN (`mip.processing.js`, `mip.shell.js`, `tsprocessing.html`): Filter ab `lg` wie bei Programme als Selects/Joins in der Toolbar (gemeinsamer `renderBarFilters`: LCN-Status-Select, Typ, Verschl.), Suche und Buttons `-sm`; Filter-Button ab `sm` mit Text (`mountFilterButton({ textFrom })`). Filterwert „Unassigned“ heißt in LCN „Nicht im Ausgang“ (war mit „Ohne LCN“ verwechselbar).
- **12-16** Programme (`mip.processing.js`, `tsprocessing.html`, `input.css`): ab `lg` alle Filter als Selects in der Toolbar statt Filter-Button und Filterzeile unter den Spaltenköpfen; Spaltenname im Optionstext statt Label; MPTS-Filter als Select (Popover-Filtermodus entfernt). Warum: ruhigerer Tabellenkopf. Hilfe DE/EN und `CLAUDE.md` nachgezogen.
- **12-16** Processing (`tsprocessing.html`, `mip.processing.js`, `input.css`, `lang/de.json`): Programme/LCN als `tabs-lift` (`tabs-lg`, unter `sm` volle Breite) mit gerahmtem Tab-Inhalt statt Karten; „Transport Streams and Network“ über den Tabs, auch bei LCN sichtbar; MPTS-Panel im Programme-Panel mit durchgehender 4-px-Linie.
  MPTS-Programmtabelle ohne Checkbox-Spalte: Auswahl per Klick auf die Namenszelle (Shift = Bereich), Tönung; Auswahlanzeige als `badge-info soft`. MPTS-Spaltenfilter als Button, der das Zuweisungs-Popover im Filtermodus öffnet (Nicht zugewiesen / Zugewiesen / M1–M16); Zeilen-Popover mit eigenem Button „Keine Zuweisung“.
  MPTS-Panel: „Auswahl aufheben“ in voller Breite, Auswahlzahl als Badge. Warum: Tabs wirkten vereinzelt, Auswahl über Klick wie bei LCN. Hilfe DE/EN und `CLAUDE.md` nachgezogen.
- **12-15** Tabellen-Interaktion (`mip.processing.js`, `input.css`, `tsprocessing.html`): Programmtabelle ohne Zeilenklick und Hover, Checkbox als Zuweisung (SPTS „In den Ausgang“); LCN und Output behalten die Auswahl per Klick auf die Namenszelle; LCN-Namensspalte wie in Programme als Schwamm, Text bis 20 rem mit Ellipse.
  Programmtabelle: Filterzeile unter dem Spaltenkopf ab `lg` (Selects je Spalte inkl. neuem CAM-Filter, Namenssuche, SPTS Dreiwege-Haken), gleicher Filterzustand wie Modal und Chips.
  Master-Detail-Listen (Tuner-/MPTS-Rail): aktive Zeile als Primary-Balken statt Rahmen. Warum: Klick hatte je Tabelle eine andere Bedeutung. Regel 24 in `CLAUDE.md` §9, Hilfe DE/EN nachgezogen.
- **12-15** Header/Sidebar/Tabellen (alle Seiten, `input.css`, `axing.js`, `mip.shell.js`, `mip.processing.js`): Header 8 rem / ab `lg` 4 rem, Sidebar-Offset angepasst; Hamburger `btn-active` statt „Hide“-Button; Dark: `select-primary` bleibt teal. Maintenance (`mip.maintenance.js`): CAM-Init nur bei Geräten mit CI-Slots (MIP 8-00 zeigte eine leere Seite).
  Programs/LCN/Output-Tabellen nur `.table-flat`, Toolbars auf Spaltenkante; LCN mit Auswahlzeile (Select all · Count · Number selected…), Action-Bar nur Discard/Apply. Hilfe DE/EN und `CLAUDE.md` nachgezogen.
  Programs: Spalte Device nur bei mehreren Kopfstellen; Sub-Tab-Änderungs-Pip oben rechts in der Tab-Ecke (`mip.processing.js`); LCN-Auswahlzeile ohne Hinweis und Button-Icon.
  Toolbars (`mip.shell.js`, `tsprocessing.html`): Filter-Button unter `md` Icon, ab `md` mit Text, ohne Zähler-Badge; LCN: Optionen und „Externes Programm hinzufügen“ als Icon-Buttons.
  Output SPTS (`mip.output.js`, `outputip.html`): Auswahlzeile mit Select-all, Count und Quick settings (wirkt nur auf die Auswahl); Spaltenbreiten an 16-px-Zellpadding angepasst, Detailzeile überspannt nur sichtbare Spalten; kompakte Zeile ohne Checkbox, geöffnete Zeile samt Detail nur mit Primary-Balken links, Bitrate im Detail, Spalte Mbps ab `lg`; MPTS: Quick settings im Kopf der Rail-Karte statt in der Action-Bar. SPTS: Discard/Apply im Fuß der Tabellenkarte statt Action-Bar. Toasts und Alerts ohne Icons (`axing.js`, `maintenance.html`). Processing (`mip.processing.js`): Apply/Discard getrennt je Tab (Programme inkl. SI/PSI · LCN), jeweils als Fuß der Tabellenkarte statt gemeinsamer Action-Bar. Tabwechsel mit offenen Änderungen: Warn-Modal (`renderTabs` `beforeChange`). LCN: doppelte Nummern nur als Warnung (Feld `input-warning`), auch beim Hinzufügen externer Programme. LCN-Filter: Device-Select bei mehreren Kopfstellen; Filter-Modals Programme und LCN breiter. Programme (SPTS): Geräte-Tabs für die Advanced settings im Modal statt Select neben dem Button; Geräte-Select oben auf der Seite.
- **12-15** Größen (`input.css`, alle Seiten, `mip.output.js`, `mip.processing.js`, `mip.shell.js`): Normalgröße 36 px statt 40 px (`--size-field` × 9, `*-sm` bleibt 32 px); `el-compact` entfernt, Tabellen-Padding als `.table-tight`.
  Hauptnav ohne `btn-lg`/`.mip-nav-btn`. Warum: eine Normalgröße statt drei Höhen, dichtere Oberfläche. `CLAUDE.md` §4/§7/§9 nachgezogen.
  Checkboxen ohne `-sm`. LCN-Tabelle (`mip.processing.js`): Device-Spalte ab `md`, Type/Encrypt unter dem Namen bis `lg`, Encrypt als Text. Output SPTS (`mip.output.js`): Device-Spalte ab `lg`, Chevron öffnet Details, Zeilenklick wählt aus, luftigere kompakte Zeilen, Spalte Mode erst ab `sm`.
- **12-15** Gerätetypen (`mip.config.js`, `mip.shell.js`, Overview/Input/Processing/Maintenance): MIP 8-00 (8 Tuner, 8 Modulatoren, kein CI) als simuliertes Gerät unter 192.168.0.41.
  Tuner-/Modulator-/CI-Zahl je Kopfstelle statt global; ohne CI kein CAM (Overview-Karte, CAM-Select, CAM-Bereich). Hilfe DE/EN und `CLAUDE.md`. Warum: besserer Überblick bei gemischten Geräten.
- **12-14** Processing Programs (SPTS + MPTS): eine flache Tabelle über alle Geräte des Ausgabetyps, responsive Spalten mit Aufklapp-Zeile, Type/Encrypt ab `lg` (`mip.processing.js`, `tsprocessing.html`). Warum: Seite war zu unruhig.
  MPTS-Panel (M · Programmzahl · Bitrate) ab `xl` rechts, darunter Drawer per „MPTS“-Button; Zuweisen an eigenes M, Action-Bar nur Discard/Apply. Suche/Filter/Chips als erste Zeile der Tabellenkarte (Programs, LCN, Output).
  Alle Seiten: „Gerät“/„Device“ mit Kürzel KS-1/HE-1, Geräte-Auswahl `select-primary`, Filter wählt auch Geräte des anderen Ausgabetyps. Warum: einheitliche Benennung.
  Deaktivierte Outline-Buttons gedämpft (Override bis Kit 3.2.1), aktiver Network-ID-Button `btn-secondary`; Hilfe DE/EN und `CLAUDE.md` nachgezogen.
- **12-14** Output SPTS (`outputip.html`, `mip.output.js`, `input.css`): editierbare Tabelle ab `md` statt `lg`; Details-Dialog ersetzt durch das Aufklapp-Detail aus dem `<template>`.
  Tabellentext 1 rem, IP-Feld schmaler, kleinere Checkbox in der kompakten Liste; Hilfe DE/EN und `CLAUDE.md` nachgezogen. Warum: einheitliche Bedienung.
  Schrift: die Output-Seite (SPTS und MPTS) läuft in Sans statt Mono. Warum: ruhigeres, einheitliches Schriftbild.
  Kopfstellen kurz: Auswahlfeld „KS" / „HE", Kennzeichen „HE-1" statt „H1" (alle Seiten, Hilfe). Warum: kompakter und eindeutiger.
- **12-14** Output (`outputip.html`, `mip.output.js`, `input.css`): MPTS und SPTS unter 1024 px mit Detail aus `<template>` wie Input; MPTS speichert je Ausgang im Detail (Quick Settings sofort).
  Device-Spalte nur bei mehreren Kopfstellen, H-Badge vor dem Programmnamen, luftigere Tabellenzeilen, breitere MPTS-Detailkarte. Warum: Bedienung auf schmalen Breiten.
  Doku: Hilfe DE/EN, `CLAUDE.md`, `docs/FALLEN.md` (S44, S45), README auf den Stand gebracht.
- **12-14** Bis zu 4 Kopfstellen in einer Oberfläche: Verwalten-Dialog, Daten je Kopfstelle (`mip-config-<h>`), LCN-Liste und Exporte anlagenweit
  (alle Seiten, `mip.config.js`, Hilfe). Weitere Geräte sind bis zur echten API simuliert. Warum: Etappe 2 nach dem Input-Umbau.
- **12-14** Seitenleiste (5 App-HTMLs): Overlay und Abdunkelung beginnen unter dem Header (`top-40 lg:top-24` statt `top-16`). Warum: Überlappung seit dem höheren Header.
- **12-14** Input (`inputrf.html`, `mip.input.js`, `input.css`): Detail als `<template>`; ab 1024 px neben der Liste, darunter als Zeile unter dem Tuner.
  Nichts vorausgewählt, Schließen per Zeile / ✕ / Discard, Rückfrage bei Änderungen, Buttons im Detail-Fuß. Suchlauf unabhängig vom Formular. Warum: Tablet-Bedienung.
  Liste 34 rem mit Chevron je Zeile (klickbar erkennbar), Spalte „Device“ ab 24 rem Listenbreite; Detail bei 1024 px mind. 400 px für Programmnamen.
  Akkordeon unter 1024 px ruhiger: keine Karte in der Karte, Balken links, ohne ✕, „Close“ solange unverändert.
- **12-11** Input (`inputrf.html`, `mip.input.js`): Tuner aktivieren per Checkbox „Enabled“ oben rechts in der Detail-Kopfzeile statt Off/On-Buttonpaar,
  „Input signal“-Select darunter links. Warum: ein Schalter, weniger Platz.
  Header (`mip.shell.js`): Hauptnav unter `sm` als Select statt gequetschter Buttons.
  Maintenance (`maintenance.html`, `mip.shell.js`, `input.css`): Area-Menü unter `lg` als Grid (1–2 Spalten) über den Karten, ab `lg` Rail links; Breadcrumb-Code entfernt
  (überschrieb die Hauptnav bei Area-/Tab-Wechsel). Warum: Area-Wahl auch auf schmalen Breiten sichtbar.
  Theme (`input.css`): daisyUI `--depth: 0` in beiden Themes — flache Controls ohne Tiefen-Effekt.
- **12-09** Header (`mip.shell.js`, 5 App-HTMLs): Hauptnav vom Seitenkopf in den Header (zweite Reihe, ab `lg` obere Reihe),
  gleich breite Buttons je Größe; Gerätetyp aus dem Header; Header 10 rem, ab `lg` 6 rem.
- **12-08** Navigation (`mip.shell.js`, `input.css`): Header 4 rem mit Gerätetyp, Hauptnav als Zeile auf der Seite (schmal gestapelt), Config-Phasen nach Kit,
  Seitenleiste nie automatisch offen, Seiten-Padding 1 rem. Input/Output: Rail als 36-rem-Tabelle mit Gerät + Control-IP, Status als Badge.
  Theme: Light stärker abgestuft, Dark-Felder dezenter; Toasts mit Schließen nur, wenn sie bleiben; Overview-Filter als Ghost-Buttons.
  Warum: Platz und Übersicht auf der dichten Geräte-UI, Vorbereitung auf Multi-device management.

- **12-06** Deploy-Paket (`tools/make-deploy.mjs`, `tools/deploy-manifest.txt`, `package.json`): `npm run deploy:pack` baut das CSS und legt
  nur die Server-Dateien (34, ca. 2,2 MB) nach `dist/`, mit Referenz- und `?v=`-Prüfung. Warum: Webroot ohne `.git`, `node_modules`, Doku und Tools.

- **12-06** Input-Seite (`inputrf.html`, `mip.input.js`, `input.css`): Tuner-Rail als 30-rem-Tabelle (Device · Tuner · Freq. · Pol. · Status), unter 1024 px volle Breite
  oben statt Select; Detail-Kopf mit Off/On-Buttons + Typ-Select ohne „Off“; Feldraster und Signal parameters folgen per Container Query der Kartenbreite
  (2 Spalten ab 30 rem, nie 3; nebeneinander ab 36 rem), Rail-Padding wie Detail-Karte. Warum: mehr Übersicht über alle 16 Tuner, schmale Detail-Karte neben der Rail.

- **12-05** Maintenance überarbeitet (`maintenance.html`, `mip.shell.js`, `mip.maintenance.js`, `input.css`): Navigation von 18 Areas
  in sechs Gruppen auf bis zu 10 flache Areas, Sammel-Areas mit gestapelten Karten, `FEATURES` steuert CAM/CAS und Lizenzkarte,
  Dokumentation als Zeilen Button + Beschreibung (inkl. M3U). Gestaltung vereinheitlicht: Karten-Rhythmus, `max-w-md`, Farbe nach
  Folge (Warning = Unterbrechung, Error = Löschen), Device info als `.table-kv`, Log-Toolbars per Container Query, Rail ab 1024 px.
  Warum: Übersicht, häufige Aufgaben direkt, einheitliche Bedienung.
- **12-05** Push-Seitenleiste (≥ 80 rem) links eingerückt (`css/input.css`): Menütext bündig mit dem Hamburger-Icon im Header.
- **12-05** Start von MIP_v5 (Ordner umbenannt aus MIP_v4, Paket `mip-v5` 5.0.0); Verlauf vor v5 nicht übernommen.
  Stand: AXING UI-Kit 3.2.0, Maintenance mit 18 Areas in sechs Gruppen, Seitenleiste und Rail als daisyUI
  „Menu with title“ ohne Teal, Altlasten (Migrationen, Aliase, Verlaufskommentare) entfernt.
  Warum: Prototyp ohne Altlasten, neuer Ausgangspunkt mit Git.
