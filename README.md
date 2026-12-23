# MIP-GUI — AXING MIP 16-06 Web UI

Prototyp der Weboberfläche für den **AXING MIP 16-06** (IPTV-Streamer mit 16 Tuner-Eingängen,
16 MPTS-Modulatoren und 6 CI-Slots): Konfiguration, Monitoring und Wartung im Browser.
Eine Oberfläche verwaltet bis zu 4 Kopfstellen (64 Tuner) mit gemeinsamer LCN-Liste.

> **Status: Prototyp.** Es gibt noch keine Geräte-Schnittstelle. Alle Werte sind Demo-Daten,
> Einstellungen werden nur im Browser (`localStorage`) gespeichert, weitere Kopfstellen sind simuliert. Die echte API folgt in Phase 6.

## Stack

Multi-Page-Anwendung ohne Framework: **Tailwind CSS 4**, **daisyUI 5** und das **AXING UI-Kit**,
dazu je Seite ein eigenes JavaScript-Modul. Oberfläche auf Englisch und Deutsch.

## Starten

```bash
npm install        # einmalig
npm run build      # erzeugt css/axing.min.css (nicht im Repository)
```

Danach das Projektverzeichnis über einen lokalen Webserver öffnen, zum Beispiel:

```bash
python -m http.server 8093
```

und im Browser `http://localhost:8093/` aufrufen. Ein direktes Öffnen der HTML-Dateien
(`file://`) funktioniert nicht vollständig, weil Übersetzungen und SAT-Datenbank per Request
geladen werden.

Während der Entwicklung baut `npm run dev` das CSS bei jeder Änderung neu.

## Seiten

| Seite | Datei | Inhalt |
|---|---|---|
| Übersicht | `index.html` | Tuner, Ausgangsstreams, CAM-Slots auf einen Blick |
| Eingang | `inputrf.html` | Tuner-Einstellungen, Suchlauf, SAT-Datenbank |
| Verarbeitung | `tsprocessing.html` | Programmauswahl, MPTS-Zuweisung, SI/PSI, LCN |
| Ausgang | `outputip.html` | Ziel-IP, Port und Modus je Stream bzw. Modulator |
| Wartung | `maintenance.html` | Gerät, Netzwerk, Ausgangssignal, Daten, CAM, CAS, SMARTPortal, Konfigurationsdatei, Lizenzen, Log |
| Hilfe | `help.html`, `help-de.html` | Bedienungshilfe (EN/DE) |

## Dokumentation

- [CLAUDE.md](CLAUDE.md) — Ist-Zustand, Architektur, Konventionen und Build-Regeln (inkl. Versionierung: eine Version für die ganze Oberfläche, hochgezählt mit `npm run bump`)
- [CHANGELOG.md](CHANGELOG.md) — Änderungen je Session
- [docs/](docs/) — Detailthemen und bekannte Fallen
