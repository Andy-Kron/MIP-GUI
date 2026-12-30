# AXING MIP 16-06: Web-Oberfläche v6 (Tabler)

Neubau der Browser-Oberfläche der AXING MIP 16-06 (IPTV-Streamer) mit **Tabler** statt Tailwind/daisyUI.
Funktionale Vorlage ist v5. Vanilla JS, mehrere HTML-Seiten, kein Framework, kein Build-Schritt.

Antworten auf Deutsch, Code-Kommentare auf Englisch. Diese Datei beschreibt nur den Ist-Zustand:
veraltete Zeilen ersetzen, nicht ergänzen.

## 1. Vorgaben von AK

- CSS: **nur** `css/tabler.min.css` und `css/axing-tabler.css`. Keine weitere CSS-Datei, kein `<style>`, kein Tailwind, kein daisyUI.
  Beide Dateien gehören AK und werden nicht ohne Auftrag geändert.
- Bedienung überwiegend wie v5, aber **keine 1:1-Kopie**: so viel Tabler-Standard wie möglich.
- Input ist die Probeseite. Die übrigen Seiten folgen einzeln, jede zur Abnahme durch AK.
- Filter nie in Primary, sondern in den normalen Farben. Umsetzung: `btn`, gewählt zusätzlich `btn-secondary`.
- Tuner Aus/Ein in Primary. Umsetzung: `btn-check` + `btn-outline-primary` in einer `btn-group`.
- Gearbeitet wird lokal in diesem Ordner, mit der Seite im Browser daneben.

Aus der v5-`CLAUDE.md` (§12) übernommen, von AK für v6 nicht eigens bestätigt: erst ein kurzer Plan, dann auf Freigabe
warten; keine Subagenten und keine automatischen Test-Schleifen ohne Auftrag.

## 2. Stand (30.12.2026, Version 6.00.02)

| Schritt | Stand |
|---|---|
| 1 Grundgerüst (Kopfzeile, Menü, Dialoge, Toasts, Sitzung, Theme, Sprache) | fertig |
| 2 Input `inputrf.html` | fertig, Farbwünsche eingearbeitet, **Abnahme durch AK offen** |
| 3 Output, Processing mit LCN, Overview, Maintenance, Hilfe | offen |
| 4 Abschluss (Gesamtprüfung, Deploy) | offen |

**Zuerst klären:** Passt Input so, und kommt Output als Nächstes? Output ist nur der Vorschlag für die Reihenfolge.

Offen oder ungetestet:
- Getestet wurde nur in Chromium (320 bis 1440 px, hell und dunkel). Firefox, Safari und ein echtes Handy fehlen.
- `inputrf.html?autoscan=1` (Suchlauf nach Config-Import) leitet am Ende auf `index.html`, die es noch nicht gibt.
- `README`, Deploy-Paket und Bump-Skript gibt es für v6 noch nicht.
- Tuner, Signalwerte und weitere Geräte sind simuliert, eine echte Geräte-API gibt es noch nicht.

## 3. Starten

```
python -m http.server 8094 --bind 127.0.0.1 --directory "C:\Users\AK\OneDrive\Coding\MIP_v6"
```

Adresse: http://localhost:8094/inputrf.html. Läuft auf 8094 schon ein Server, diesen nutzen.
Per Doppelklick (`file://`) lädt die Seite nicht vollständig. Nach Änderungen mit Strg+F5 neu laden.

## 4. Aufbau

```
inputrf.html              Input-Seite samt <template id="tuner-detail-template">
css/                      Tabler 1.8.6 und AXING-Theme (Farben, IBM Plex, Logo)
img/icons.svg             Sprite aus Tabler-Icons
js/tabler.min.js          Tabler-JS 1.8.6 (Dropdown, Modal, Toast, Collapse)
js/tabler-theme.min.js    setzt hell/dunkel, steht als Erstes im <body>
js/mip.init.js            setzt <html lang>, steht im <head>
js/mip.version.js         Versionsnummer
js/mip.mock.js            Testdaten            (unverändert aus v5)
js/mip.config.js          MipConfig, Datenmodell (unverändert aus v5)
js/mip.core.js            Helfer ohne Markup: Sprache, Prüfungen, Sortierung, Streams, Log, Status
js/mip.shell.js           alles Sichtbare, das Seiten teilen: Menü, Schritte, Geräteleiste, Toast, Dialoge, Sitzung
js/mip.input.js           Logik der Input-Seite
lang/de.json              deutsche Texte (unverändert aus v5; der englische Text ist der Schlüssel)
satdb/ fonts/ logos/      Assets aus v5
```

Die Skripte laden in dieser Reihenfolge: tabler, version, mock, config, core, shell, Seitenmodul.

**Neue Seite anlegen**
1. Kopf, Seitenrahmen und Skriptliste aus `inputrf.html` übernehmen, Dateinamen wie in v5 (`outputip.html`, `tsprocessing.html`, `index.html`, `maintenance.html`).
2. Logik aus dem v5-Modul übernehmen, Markup neu mit Tabler-Komponenten schreiben. v5-Helfer, die noch fehlen, nach `mip.core.js` (ohne Markup) oder `mip.shell.js` (sichtbar).
3. Die Seite in `READY` in `js/mip.shell.js` eintragen. Alles, was dort fehlt, ist im Menü und in den Schritten gesperrt.
4. Neue Texte in `lang/de.json` ergänzen.

**Version:** Nach Änderungen an JS, CSS oder `de.json` die Nummer hochzählen, sonst zeigt der Browser alte Dateien.
Sie steht in `js/mip.version.js` und in jedem `?v=` aller HTML-Seiten und muss überall gleich sein.

## 5. Regeln für Markup und Verhalten

- Erst in den Tabler-Docs nachsehen (https://docs.tabler.io), dann Tabler-Klassen und Utilities nutzen. Fehlt etwas, eine andere Tabler-Komponente wählen statt eigenes CSS.
- Icons: `window.icon("name")` bzw. `<svg class="icon"><use href="./img/icons.svg#name"/></svg>`. Ein neues Icon als `<symbol>` ins Sprite aufnehmen.
- Liste und Detail: ab `lg` (992 px) nebeneinander, darunter das Detail als Zeile unter dem Eintrag. Der Wert steht auch in `matchMedia` in `mip.input.js`.
- Unter `sm` und in schmalen Listen entfallen Spalten und ihre Werte wandern in die Nachbarzelle (Gerät zum Tuner, Polarisation zur Frequenz). Bei 320 px darf nichts seitlich überstehen.
- Verwerfen / Speichern sitzen im klebenden Fuß der Detailkarte. Ungespeicherte Änderungen zeigt dort ein Hinweis „Ungespeicherte Änderungen“, Wechseln und Schließen fragen nach.
- LNB-Spannung und Polarisation im Detail sind neutrale `nav-segmented` mit Radios.
- Aktive Filter erscheinen als `tag` mit ✕ über der Tabelle.
- `active` auf einem normalen `.btn` erzeugt einen Rand in Primary, für Filter also nicht verwenden.
- Dynamisch erzeugtes Markup mit `t()` oder `translatePage(teilbaum)` übersetzen und Werte mit `escapeHtml` einsetzen.
- Eine Kopfstelle heißt in der Oberfläche „Gerät“, ihr Kürzel ist `D-1`. Bei nur einem Gerät entfallen Geräteleiste und Gerätespalte.
- Der Browser-Speicher nutzt dieselben Schlüssel wie v5, nur das Theme liegt unter `tabler-theme`.
- `mip-config-<h>` nur über `MipConfig` schreiben.

Bewusst anders als v5: Menü mit Aufklapplisten in der Kopfzeile statt Seitenleiste, Schritte als `steps` statt Karten,
Hinweis im Fuß statt gelber Linie.

## 6. Verhältnis zu v5 und GitHub

- v5 liegt in `C:\Users\AK\OneDrive\Coding\MIP_v5`. Sie ist nur Vorlage und wird bei der v6-Arbeit nicht geändert. Ihre `CLAUDE.md` beschreibt in §6 das Datenmodell und in §8 jede Seite; ihre CSS-Regeln gelten hier nicht.
- Daneben liegt ein Ordner `Coding\Tabler`. Sein Inhalt wurde beim Bau von v6 nicht angesehen.
- GitHub: `andy-kron/mip-gui` (privat), Branch `claude/project-thread-ah29dq`, Unterordner `v6/`. Nicht nach `main` übernommen, kein Pull Request.
- Dieser Ordner wurde als Kopie befüllt, nicht geklont. Lokale Änderungen kommen **nicht** von selbst nach GitHub. Maßgeblich ist ab jetzt dieser Ordner; wie v6 versioniert wird, ist mit AK noch zu klären. Bis dahin nicht pushen.

## 7. Prüfen vor der Übergabe

`node --check` auf geänderte JS-Dateien, `de.json` auf gültiges JSON. Im Browser: keine Fehler in der Konsole, hell und dunkel,
Breiten 320, 375, 768, 1000 und 1280 px ohne seitlichen Überlauf, ein und zwei Geräte, Bedienung per Tastatur.

## 8. Tabler-Skill

Im Konto und im v5-Repo ist keiner installiert. Tabler bietet einen offiziellen an
(https://docs.tabler.io/ui/getting-started/ai, `npx skills add tabler/tabler`). Nur nach Rückfrage installieren.
