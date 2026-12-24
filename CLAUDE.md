# AXING MIP 16-06 — Web UI v5

Browser-basierte Konfigurations- und Monitoring-Oberfläche für die **AXING MIP 16-06**
(IPTV-Streamer, 16 Tuner-Eingänge + 16 MPTS-Modulatoren + 6 CI-Slots).
Multi-Page-Anwendung ohne Framework, Frontend-Foundation **Tailwind 4 + DaisyUI 5 + AXING UI-Kit**.

Historie: siehe [CHANGELOG.md](CHANGELOG.md) und `git log`.

---

## 0. Pflegeregeln für dieses Dokument

1. **Ein Ist-Zustand pro Sachverhalt.** Keine `seit <Datum>` / `vorher` / `war kurz` /
   `davor 56 px`. Eine Änderung heißt: **alte Zeile ersetzen, nicht ergänzen.**
   Begründungen nur, wenn sie eine künftige Entscheidung steuern.
2. **Changelog gehört in [CHANGELOG.md](CHANGELOG.md)** — max. 5 Zeilen pro Session
   (Was · Wo · Warum). Verworfene Iterationen, Zwischenstände und Versions-Bumps
   kommen dort **nicht** vor.
3. **Nichts dokumentieren, was aus dem Code ablesbar ist** — keine Klassenlisten,
   Spaltenbreiten, IDs, Zeilennummern. Zeilennummern (`mip.output.js:638`) veralten
   beim nächsten Commit und sind damit schlimmer als keine Angabe.
4. **DaisyUI-Verhalten nicht erklären, nur Abweichungen.** Was DaisyUI 5 / Tailwind 4
   von Haus aus tun, steht in deren Docs. Hier stehen nur Projekt-Overrides,
   Custom-Klassen (§7) und die Fallen, die uns real getroffen haben (§9).
5. **Harte Obergrenze 500 Zeilen.** Wird sie überschritten: Detailtiefe nach
   `docs/<thema>.md` auslagern und von hier verlinken — nicht hier weiterwachsen lassen.

---

## 1. Tech-Stack

| Schicht | Tool |
|---|---|
| Utility-CSS | Tailwind 4 (CSS-first via `@theme`) |
| Component-Library | DaisyUI 5 |
| Theme + Komponenten-Regeln | **AXING UI-Kit 3.3.1** — festgehaltene Kopie `css/axing-ui-kit.css` (= Kit-`src/input.css`, hier nie editieren), dazu Kit-`axing-icons.css`, `theme-init.js`, `theme-switcher.js`, Fonts, Logos |
| Icons | `css/axing-icons.css` (Kit-Kopie) — Tabler-Style-SVGs als `mask-image` |
| Fonts | IBM Plex Sans + Mono als Variable-woff2, `@font-face` aus dem Kit-Build |
| Helpers | `js/axing.js` (Sidebar, Toast, Confirm, Countdown …) + MIP-Erweiterungen |
| Domain-Logik | eigene Module (`MipConfig`, Page-Module, i18n) |
| Build | npm + `tailwindcss --watch / --minify` |

**Kein Framework, kein SPA-Router** — Multi-Page mit per-Page-JS-Modul.

---

## 2. Projektstruktur

```
MIP_v5/
├── index.html            Overview
├── inputrf.html          Input — Tuner-Config, SAT-DB-Scan
├── tsprocessing.html     Processing/Programmauswahl, SI/PSI, LCN
├── outputip.html         Streams (SPTS/MPTS)
├── maintenance.html      Maintenance mit bis zu 10 Areas (flache Liste, Areas + Artikel)
├── help.html / help-de.html   Standalone-Hilfe (eigenes Inline-CSS, kein Shell-Skeleton)
│
├── css/  input.css (Source-of-Truth) · axing-ui-kit.css (Kit-Kopie) · axing.min.css (Build-Output, gitignored)
│         axing-icons.css (Kit-Kopie)
├── js/   mip.init · theme-init + theme-switcher (Kit) · axing · mip.shell · mip.config
│         mip.version (Version, §2) · mip.mock (Testdaten bis Phase 6: Geräteinfo, Nachbarn, CAM, Logs, PIDs, Signal-Simulation)
│         mip.overview · mip.input · mip.processing · mip.lcn (LCN-Reiter, initLcnTab) · mip.output · mip.maintenance · mip.export (M3U, CSV, Ausdruck)
│         sortable.min.js (SortableJS, LCN-Drag&Drop)
├── lang/de.json          DE-Translations (EN = Key-Fallback)
├── tools/                bump.mjs (Version, §2) · make-deploy.mjs + deploy-manifest.txt — Deploy-Paket nach dist/ (§3)
├── fonts/ logos/ satdb/  Assets (SAT-DB ~693 KB)
└── package.json .gitignore README.md CLAUDE.md CHANGELOG.md
```

5 App-HTMLs teilen sich das Shell-Skeleton (Header/Sidebar/Footer via `mip.shell.js`); Help-Seiten
(`help.html`/`help-de.html`) bleiben ohne Shell, laden aber dieselben `axing.min.css`/
`axing-icons.css` (siehe §8). `maintenance.html` bündelt alle Maintenance-Areas als eine Datei — siehe §8.

**Version:** **eine** Nummer für die ganze Oberfläche, `<Firmware>.<Stand>` (z. B. `5.03.01`), in
`js/mip.version.js` (`window.MIP_VERSION`). Sie ist zugleich die angezeigte Firmware-Version (Footer, Overview,
Geräteinfo, Log) und das `?v=` jeder CSS-/JS-Ref. **Nach jeder Änderung an JS, CSS oder `lang/de.json`
`npm run bump`** (einmal je Arbeitsschritt) — ohne ihn serviert der Browser das gecachte File. Das Skript
zählt den Stand hoch und schreibt ihn in alle HTML-Dateien; nichts von Hand ändern. Neue Firmware-Version:
`npm run bump -- --set 5.04.01`. `lang/de.json` wird mit dem `?v=` von `mip.shell.js` geladen.

---

## 3. Setup & Build

```bash
npm install                       # einmalig
npm run dev                       # tailwindcss --watch
npm run build                     # tailwindcss --minify → css/axing.min.css
npm run bump                      # UI-Version hochzählen, Pflicht nach jeder JS-/CSS-/de.json-Änderung (§2)
```

Zweites Terminal / VS Code: Live Server auf `index.html`.
**Kommando „iPhone-Test“** (auch „am iPhone testen“, „Server fürs Handy“ o. ä.): ohne Rückfrage und ohne Plan den
lokalen Server starten, kein `dist/`-Upload. Vorher `npm run build`, dann im Terminal des Nutzers
`python -m http.server 8000 --directory "C:\Users\AK\OneDrive\Coding\MIP_v5"` (läuft auf 8000 schon einer, diesen
nutzen; nicht den Vorschau-Server, er ist nur am PC erreichbar). Aktuelle IPv4 ermitteln und die vollständige Adresse
`http://<IP>:8000/index.html` nennen, dazu „Beenden mit Strg+C“. Firewall, Fehlersuche, Messen am Gerät:
[docs/IOS_TEST.md](docs/IOS_TEST.md).

`css/axing.min.css` ist gitignored — vor dem Push lokal bauen, nicht committen.

**Deploy-Paket:** `npm run deploy:pack` baut das CSS und kopiert **nur** die Dateien aus
`tools/deploy-manifest.txt` nach `dist/` (vorher geleert; gitignored) — das ist der Inhalt des Webroots. Der Packer bricht ab,
wenn eine Seite/JS/CSS/Manifest eine nicht gelistete Datei lädt, eine gelistete fehlt oder nicht getrackt ist (Ausnahme:
`css/axing.min.css`) oder dieselbe Datei mit verschiedenen `?v=` eingebunden wird. `-- --check` prüft ohne Build/Kopie.
Neue Laufzeit-Datei (Skript, Bild, Font) ⇒ ins Manifest eintragen. Upload macht der Nutzer.

**`css/input.css`** ist Source-of-Truth, Reihenfolge nicht ändern:
`@import "./axing-ui-kit.css"` (Tailwind, daisyUI, Themes, Fonts, Kit-Regeln) → `@source`-Pfade →
`@source inline(...)`-Safelist für string-konstruierte Klassen → MIP-Tokens (`@theme`, `svc`-Farben je Theme,
`--fs-*`) → Überschriften-Skala → MIP-Custom-Block.

**Kit-Update:** Kit-`src/input.css` als `css/axing-ui-kit.css` (Kopfkommentar mit Version), dazu `axing-icons.css`,
`theme-init.js`, `theme-switcher.js`, Fonts/Logos kopieren und die Kit-Versionen von `daisyui`/`tailwindcss` in
`package.json` übernehmen; Kit-`CHANGELOG.md` ab der alten Version lesen. Die Kit-Kopie hier nie editieren.

**Verifikation vor Commit:** `npm run bump` ausgeführt (§2), `node --check` auf geänderte JS-Module, `lang/de.json`
auf valides JSON, `npm run build` clean, neue Custom-Klassen im Minify-Output vorhanden.

---

## 4. Layout-Shell

```
┌──────────────────────────────────────────────────────────┐
│ HEADER (8rem, ab lg 5rem) — Burger · Logo · Hauptnav      │
│                        · Status-Pip · User · Settings     │
├──────────┬───────────────────────────────────────────────┤
│ SIDEBAR  │ MAIN                                          │
│ (default │  Config-Phasen · h1                           │
│  zu)     │  Sections …                                   │
│          │  Discard / Apply im Fuß der Karte             │
├──────────┴───────────────────────────────────────────────┤
│ FOOTER (h-16, im Flow)                                    │
└──────────────────────────────────────────────────────────┘
```

- **Header** — Höhe 8 rem (zwei Reihen), ab `lg` 5 rem (`lg:h-20`, eine Reihe); sitzt als erstes Flow-Item im
  Flex-Column-Body und scrollt auf jeder Viewport-Breite mit der Seite weg
  (kein `fixed`/`sticky`). `<main>` braucht dadurch keine Fixed-Header-Clearance.
  Fläche `base-100`, untere Linie `divider` als Inset-Schatten (Kit-Muster, keine Teal-Tönung).
  Obere Reihe: Burger · Logo (unter `sm` nur das „a“) · Status-Pip · User · Settings; unter `lg` steht die Hauptnav darunter
  (zweite Reihe, `flex-wrap`, 1 rem Abstand zur oberen Reihe), ab `lg` rückt sie hinter das Logo in die obere Reihe. Kein Gerätetyp im Header (steht im Footer).
- **Hauptnavigation** — im Header (`renderMainNav`): Overview · Configuration · Maintenance als `join`, je ein Link auf die
  erste Seite der Gruppe, alle gleich breit, inaktive mit `base-100`-Fläche wie die Config-Phasen. Unter `sm` ein Select über die volle Breite (Primary-Hintergrund, helle Liste); ab `sm` horizontal in Normalgröße; unter `md` über die volle Breite gestreckt; ab `md`
  mit `w-44`, in der zweiten Reihe ungestreckt und zentriert, ab `lg` in der oberen Reihe, dort zwischen Logo und rechtem Icon-Cluster zentriert.
- **Sitzungs-Timer** (Header, `startLogoutTimer` in `mip.shell.js`) — simulierte Sitzung, Ziel in `localStorage` (`mip-session` = `{deadline, duration}`), von allen Seiten und Tabs geteilt; Standard 10 min. Tippen verlängert nicht (erreicht das Gerät nicht), nur „Eingeloggt bleiben“ und ein erfolgreiches `MipConfig.save` (`MipSession.touch()`). Bei 60 s Warn-Dialog („Eingeloggt bleiben“ / „Jetzt ausloggen“), bei 0 ein nicht schließbarer „Ausgeloggt“-Dialog (`showModal` macht die Seite inert, Header zeigt „Ausgeloggt“) mit „Anmelden“ = Neuladen, bis dahin bleibt der Zustand über Seitenwechsel bestehen. Der Logout-Button im Benutzermenü beendet die Sitzung genauso. Test-Haken: `?logout=<Sekunden>` startet eine frische Sitzung dieser Länge (`?logout=600` = Standard).
- **Popover-Dropdowns** (User, Settings) — Popover API + `anchor-name`/
  `position-anchor`, Trigger und Popover sind **Siblings**. Positionierung läuft
  nativ über CSS Anchor Positioning, kein JS-Fallback mehr (siehe S33).
- **Sidebar** — Fläche als Overlay `base-100`, eingebettet `base-200`; `#sidebar` liegt im `.shell-row`-Wrapper (umschließt Sidebar +
  Main; §7). Zwei-Schwellen-Verhalten, gesteuert in
  `axing.js`: **< 110 rem (1760 px)** Overlay-Drawer mit Backdrop unter dem Header (`position: fixed`,
  default zu, schließt bei Nav-Klick/Escape/Backdrop); **≥ 110 rem** In-Flow-
  Push-Spalte am linken Fensterrand (voll­höhe bis zum Footer, Nav sticky, kein Backdrop,
  bleibt bei Nav-Klick offen, 1,5 rem zwischen ihrer Linie und dem Inhalt). Sie schmälert den Inhalt nie: Main behält
  80 rem und steht mittig (110 rem = 80 rem + zweimal 14,5 rem für Sidebar und Abstand; bewusste Abweichung von den Tailwind-Breakpoints); auf jeder Breite default zu.
  Ein expliziter Toggle im Push-Modus wird in `mip-nav-aside` persistiert. Header-Hamburger immer sichtbar (kein Icon-Swap; offen = `btn-active` + `aria-expanded`), zugleich der einzige Schließen-Button (kein „Hide“ in der Sidebar). Nav (`renderSidebarNav`, daisyUI „Menu with title“): Overview,
  Configuration, Maintenance (nicht einklappbar) mit derselben flachen Area-Liste wie der Rail;
  Links unter einem Titel leicht eingerückt (`ps-6`); aktiver Link = `aria-current="page"` im
  nativen daisyUI-Stil, kein Primary/Teal. Auf Maintenance blendet ein offenes Push-Aside die Area-Spalte aus
  (`:has()`, die Areas stehen ohnehin in der Nav).
- **Main** — `min-w-0` ist Pflicht (Flex-Min-Width-Falle bei breiten Tabellen).
  Sub-Sections als `<section data-sec="…">`-Geschwister, aktiv = `hidden` weg,
  Umschaltung über `?sec=`-URL-Parameter. Jede Seite ohne eigenes `<h1>` bekommt automatisch
  Titel + eine kurze, max. zweisätzige Bedienungs-Beschreibung injiziert (`injectPageH1` /
  `PAGE_DESCRIPTIONS` in `mip.shell.js`, nach dem Nav-Host der Seite) — nur Overview hat
  ein eigenes `<h1>` und wird übersprungen.
- **Drawer-Right** — Single-Instance, Inhalt wird beim Öffnen ersetzt (kein Stack).
  `openDrawer({title, body, context})` / `closeDrawer()`; `context` macht den
  Re-Open desselben Items zum Toggle. Breite 19 rem, MPTS-Drawer (`data-context="mpts"`) 15 rem.
- **Footer** — `h-16`, `base-300` mit Linie oben (`border-divider`); Gerätekennung links,
  „© AXING AG“ rechts. Bewusst ohne Kit-Rechtslinks und App-Titel (Geräte-LAN, oft offline).
- **Breakpoints** — Tailwind-Standard (Kit-Regel), aber **ab 1000 px 8 px (0,5 rem) tiefer** (maximierter Edge zieht 8 px Fensterrahmen ab, Root-CLAUDE.md „Breakpoints“): `@theme` in `input.css` setzt `lg` = 63,5 rem, `xl` = 79,5 rem, `2xl` = 95,5 rem, die Klassen `lg:`/`xl:` bleiben unverändert; `@media`-Regeln und `matchMedia` im JS nutzen 63,5 rem statt 64 rem, die Push-Sidebar 109,5 rem statt 110 rem (bewusst kein Tailwind-Breakpoint); der Processing-Content nutzt `sm`/`xl`
  (640 / 1272 px; Typ-/Encrypt-Spalten ab `xl`) und teilt sich `lg` (1024 px, ab dort steht das Modulator-Panel rechts) mit der App-Shell. Die Config-Phasen stapeln sich bei schmalem Container (Kit „Steps / Phases“).
  App-Content-Cap `max-w-screen-xl` (80 rem);
  Abstand zwischen den Karten der Overview und der Maintenance-Areas `gap-8` (bewusste Abweichung vom Kit, das `gap-6` für Blöcke vorsieht);
  Main-, Header- und Footer-Innenabstand bei jeder Breite `px-4` (bewusste Abweichung vom Kit: dichte Geräte-UI);
  nur neben einer Seitenspalte sind es zum Inhalt 1,5 rem (Push-Sidebar) bzw. 2 rem (Maintenance-Areas).

---

## 5. Theme

| Theme | `data-theme` |
|---|---|
| Light | `axing-light` |
| Dark | `axing-dark` |

- Themes, Farben und Tokens kommen unverändert aus dem Kit (Werte und Begründung: Kit-`design/DESIGN.md`).
- localStorage-Key `axing-theme` (`light` / `dark` / `system`), Umschalter = Kit-`theme-switcher.js`
  (Theme-Gruppe im Settings-Popover, `aria-pressed` + Häkchen).
- `js/mip.init.js` (setzt `<html lang>`) und
  Kit-`js/theme-init.js` laufen **synchron vor allen CSS-Links** im `<head>`; die Hilfe-Seiten laden nur `theme-init.js`.
- MIP-eigene Farben: `--color-svc-radio`/`--color-svc-data` (je Theme) und ein Light-Override des Kits für
  `base-200`/`base-300` (stärkere Abstufung, „slate-75“/„slate-150“) in `input.css`. Dark: Eingabe-/Auswahlfelder
  aktiv `base-200`, gesperrt leicht heller als die Karte und ohne Rand.

---

## 6. Shared Patterns

### 6.1 `MipConfig` (`js/mip.config.js`)

Single-Source-of-Truth für bis zu 4 Kopfstellen (`MAX_HEADENDS`; D-1 = `HOST`, das ausliefernde Gerät, nicht entfernbar).
**Gerätetypen** (`MODELS`: MIP 16-06 = 16 Tuner/16 Modulatoren/6 CI, MIP 8-00 = 8/8/0): D-1 ist stets 16-06, eine weitere Kopfstelle bekommt beim Hinzufügen den Typ, den `MIP_MOCK.neighbors` (`mip.mock.js`) zu ihrer Control-IP meldet (derzeit 192.168.0.41 = 8-00), und behält ihn in `device.model`, auch wenn sich die IP ändert. Jedes Apply der Wartung lädt die Konfiguration frisch und setzt nur die Felder seines Formulars. Schleifen über eine Kopfstelle nutzen `tunerCount(h)` / `mptsCount(h)` / `ciSlots(h)`; `TUNER_COUNT` (16, nur intern) ist die Blockbreite der laufenden ID und die Standardform. Ohne CI-Slots gibt es kein CAM (Feature `cam` folgt der gewählten Kopfstelle, Overview-Karte und CAM-Select entfallen).
Gespeicherter Stand je Kopfstelle = `deepMerge(DEFAULTS, gespeichert)`, ohne Versionsnummer und ohne Migration. Einzige Angleichung beim Laden (`complete`): Bei einer MPTS-Kopfstelle gilt eine Zuweisung (`mpts > 0`) als Auswahl (`select = 1`), weil `select` mit SPTS geteilt ist und nach einem Moduswechsel veraltet sein kann.
`load(h)` hängt `cfg.hid` an; `save(cfg)` und alle Helfer mit `cfg` nutzen es (wird nicht gespeichert).
Typ, Name und IP je Kopfstelle hält `info(h)` im Speicher; `write`/`purge` und das `storage`-Event verwerfen sie – `mip-config-<h>` daher nie an `MipConfig` vorbei schreiben.
Nie 16 oder 6 hardcoden — Zahlen kommen aus `tunerCount(h)` / `mptsCount(h)` / `ciSlots(h)`.

API: `load` · `save` (mtime-Race-Check je Kopfstelle) · `headends` · `current` (`?he=` / zuletzt gewählt) · `info` ·
`addHeadend` · `removeHeadend` · `loadSite`/`saveSite` · `scanKey`/`noLockKey`/`camKey` · `loadCam`/`saveCam` · `orphanDecrypts` · `headendFilter`/`setHeadendFilter` · `loadScan(h, n)` (Suchlauf oder `null`) · `runId`/`hidOf`/`numOf` · `exportJson` / `importJson` /
`applyImport` (ganze Anlage) · `buildServicesFromScan` · `loadTuners` · `isTunerEnabled` · `serviceTypeLabel` ·
`lnbModeLabel` · `getTunerScanIds` · `resolveMptsIds` · `clearAll(h)` (behält Output-Type + Network).

Zweige je Kopfstelle: `device` · `tuners` · `output` · `services` · `spts` · `mpts` · `cam` · `sipsi` · `network`.
Anlagenweit (`mip-site`): `headends` · `externalServices` · `lcnOrder` · `lcnRemoved` (aus der LCN-Liste entfernte Programme = Pool) ·
`lcnKept` (Kopie der nummerierten LCN-Zeilen; fehlt das Programm später, bleibt die Zeile „Not available“ samt Nummer, kommt es zurück, erhält es sie wieder).

localStorage-Keys: `mip-site` · `mip-config-<h>` · `mip-tuner-<h>-<n>` (Scan) · `mip-tuner-nolock-<h>-<n>` ·
`mip-cam-<h>` · `mip-log` (max 200) · `mip-headend` · `mip-headend-filter` · `mip-lang` · `axing-theme` ·
`mip-lcn-view` · `mip-session` · `mip-nav-aside` (Push-Sidebar offen/zu).

Seiten über mehrere Kopfstellen adressieren Tuner/Modulatoren mit **laufender ID** `runId(h, n)` = `(h-1)*16+n`
(Input, Output, LCN, Deep-Link `?highlight=`); `?tuner=` bleibt die lokale Nummer und kommt mit `?he=`.
Weitere Kopfstellen sind bis Phase 6 simuliert (starten leer).

### 6.2 i18n

`window.t(key)` (DE oder Key-Fallback) · `translatePage(root?)` · `setLang('en'|'de')`.
Markup: `data-i18n`, `-placeholder`, `-title`, `-aria-label`.
**Jeder dynamisch erzeugte Subtree braucht `translatePage(subtree)`** — siehe S30.

### 6.3 Helpers (`axing.js` + `mip.shell.js`)

| Helper | Zweck |
|---|---|
| `showToast(msg,{variant,duration})` | Soft-Alert |
| `confirmDialog({…})` → `Promise<boolean>` | `variant` färbt den OK-Button, `infoOnly` blendet Abbrechen aus |
| `confirmDiscard(message, confirmText?, cancelText?)` | Rückfrage „Ungespeicherte Änderungen“, Texte als i18n-Keys |
| `showCountdown({…})` | Reboot / Firmware / Reset |
| `checkFields(fields, isValid?)` · `numberInRange(el)` · `isHostIp(v)` | Prüfung vor jedem Apply: ungültige Felder rot, Toast, Fokus, nichts gespeichert; gesperrte und ausgeblendete Felder zählen nicht. Grenzen stehen als `min`/`max` im Markup |
| `safeLocalStorageSet(k,v,label)` | Quota-Handling mit Toast + Log |
| `addLog(level,msg)` · `escapeHtml(s)` | Live-Log, XSS-Schutz bei String-Concat |
| `svcName(s)` / `svcSid(s)` | respektieren `nameOv` / `sidOv` |
| `setupFocusTrap(modalEl)` | Modals + Overlay-Drawer |
| `openDrawer` / `closeDrawer` / `getDrawerContext()` | Drawer-API; `getDrawerContext` verhindert Shadow-State (S20) |
| `patchRows(host, next, keep)` | Tabellenzeilen schreiben: gleicht vorhandene Zeilen an, tauscht nur bei anderem `data-*` (S46); nach dem Zeichnen keine Listener je Zeile anhängen |
| `flashRow(el, ms)` | Highlight-Puls, u. a. für Deep-Links |
| `mountSubSections({…})` | kanonischer Sub-Section-Switcher |
| `renderTabs(…)` · `renderConfigTabs(…)` · `syncNav()` | Tab-Bars inkl. `?sec=`-Routing (siehe §8) |
| `emptyRow(colspan,msg,opts)` | kanonisches Empty-Row-Markup |
| `filterSet({filters, ids, clearFn, after})` | Filterliste einer Tabelle (`{kind, chip, clear}`): Zähler, Chips, Einzel-Löschen, Zurücksetzen, „x von y“ (Programme, LCN, Output SPTS) |
| `tunerTag(id)` | Tuner-Kürzel aus laufender ID („T3“, bei mehreren Geräten „D-2 · T3“) |
| `outputStreams(cfg)` · `destCounts(cfgs, skip?)` / `destKey(o)` | Einzige Regel für „an“ (eingeschaltet mit IP **und** Port), Ausgangsrate und doppelte Ziele (Anzahl > 1 = doppelt, SPTS und MPTS zusammen); genutzt von Overview, Output, Geräteinfo und Snapshot |
| `mptsOutputBitrate(m,payload)` · `transmodBitrate(cfg,n)` · `renderCapacityBar(used,{cap})` | Ausgangsrate eines Modulators (VBR / CBR auto / CBR) · Auslastungsbalken (Nutzlast der Programme). Die Transponder-Bitrate (`scan.br`) berechnet der Suchlauf aus SR, Modulation und FEC der SAT-DB (DVB-S mit Reed-Solomon, DVB-S2 ohne Pilots); bei Transmodulator ist sie die Bitrate des Modulators |
| `downloadBlob(content,filename,mime)` | inkl. `revokeObjectURL` (Pflicht) |
| `bindFilePicker(fileId,btnId)` | File-Input → Button-Enable |
| `setInnerHTMLPreservingFocus(el,html)` | Fokus + Cursor über `innerHTML=` retten |
| `rowPicker(selection, order)` · `combinedEit(cfg)` | Zeilenauswahl per Klick und Shift (Programme, LCN, SPTS-Ausgang) · Daten der Combined-EIT-Zeile (Output, Overview) oder `null` |
| `buildM3uContent()` · `exportLcnCsv()` · `exportStreamsCsv()` · `buildSnapshotHtml(h, dev)` | alle Exporte und der Ausdruck, nur auf Maintenance (`mip.export.js`); Regel für „an“ und Ziel aus `outputStreams` |

**Benennung:** in der Oberfläche heißt eine Kopfstelle stets „Gerät“ / „Device“, ihr Kürzel stets `headendTag(h)` = `D-1` in allen Sprachen (Code-Namen bleiben `headend`).

**Kopfstellen-UI** (`mip.shell.js`): `renderHeadendSelect` (Auswahlfeld, ohne `onChange` = Seite mit `?he=` neu laden),
`deviceChip(h)`, `headendLabel(h)`, `openHeadendDialog()` (Settings-Menü „Manage devices“ und Neighbors-Karte; aus
`MIP_MOCK.neighbors` oder per IP). Bei nur einer Kopfstelle erscheinen weder Auswahlfelder noch „D-1“-Kennzeichen.
Geräteleiste (`renderHeadendTabs`, `all: true`: Tab je Gerät plus „All devices“, Wechsel ohne Neuladen) auf Overview, Input und Output über dem Inhalt; die Auswahl ist gemeinsam gespeichert (`mip-headend-filter`). Auf Input ist sie nicht mehr im Filter-Dialog.

### 6.4 Routing

`?he=H` (Kopfstelle) · `?sec=ID` (Sub-Section) · `?tuner=N` · `?svc=SID` · `?slot=N` · `?tab=KEY` ·
`?highlight=…` (Row-Flash) · `?advanced=eit` (Processing: öffnet die Advanced-settings-
Modal, klappt die EIT-Card auf und scrollt sie ins Bild — Deep-Link von Output's
Combined-EIT-Zeile) · `?autoscan=1` (nach Config-Import, scannt alle aktivierten
Tuner nacheinander und springt danach auf die Overview).
Jede Seite wertet ihre Parameter beim Laden selbst aus.
Discard/Reset niemals per `location.reload()` — sonst geht der `?sec=`-Tab verloren.

---

## 7. Custom-CSS-Klassen

Alles in `css/input.css`. **Nur diese Klassen sind Projekt-Erfindung — alles andere ist
DaisyUI 5 und wird hier nicht dokumentiert.**

| Klasse / Token | Zweck |
|---|---|
| `.modal-box` | höchstens 95 dvh hoch (Override), der Inhalt scrollt — Hintergrund bleibt sichtbar |
| `.table-tight` | Tabelle mit 0.5 rem Cell-Padding bei Normalgröße und voller Font-Size (Gegenstück zu `.table-sm`); zwei Klassen, damit es `.table-flat` übersticht |
| `.table-narrow` | trimmt **horizontales** Cell-Padding auf 0.25 rem |
| `.table-flat` | trimmt **vertikales** Cell-Padding auf 0.25 rem (kombinierbar mit `.table-narrow`) |
| `.sticky-thead-card-lg` | Sticky-`<th>` ab 64 rem (S16a) |
| `.drawer-right` | Single-Instance-Overlay von rechts |
| `.shell-row` | Wrapper um `#sidebar` + `#main-content`; trägt den 80rem-Content-Cap + vertikalen Flex-Grow. Ab 110 rem Grid `1fr · 80rem · 1fr`, mit offener Sidebar linke Spur mind. 14,5 rem, rechte mind. 1,5 rem (Sidebar am linken Fensterrand); darunter Block (Sidebar als `fixed`-Overlay) — §4. Auf Maintenance von 64 bis 110 rem `flex` mit voller Breite (S47) |
| `.pip` / `.pip-pulse` | Status-Punkt, projektweit 0.5 rem (`.pip-lg` = 1 rem, für die CAM-Status-Pips in Programs/LCN); bewusst kein DaisyUI `status` — dezenter Idle-Ton (`--color-divider` statt `status-neutral`s dunklem `--color-neutral`) und die Pulse-Glow-Animation haben dort kein Äquivalent |
| `.kv` | Label-Wert-Paare (`.kv-fixed` = fixe Label-Spalte von 8 rem, immer zweispaltig). Regel: bis 6 Paare `dl.kv-fixed`, längere Listen als `table.table-kv` mit Zeilenlinien, deren Wert-Spalte ab `sm` bündig mit `.kv-fixed` beginnt |
| `.table-kv` | Lange Label-Wert-Liste als Tabelle: unter `sm` Label über Wert, ab `sm` zweispaltig mit bündiger Wert-Spalte wie `.kv-fixed`; zusammen mit `.table-flat` |
| `.expand-chevron` | Chevron der aufklappbaren Programmzeilen |
| `.row-flash` | Highlight-Puls von `flashRow`; eigene Klasse, weil `bg-primary/10` die Auswahl-Tönung ist |
| `.th-sort` / `.th-sort-ind` | Sortier-Klick-Target + Indikator (kein Inline-`cursor-pointer`) |
| `.rail-detail-md` / `.rail-detail-rail` / `.rail-detail-panel` / `.rail-detail-field-grid` / `.rail-detail-hr` / `.rail-detail-split` | Master-Detail-Rail+Detail-Layout, geteilt von Input (Tuner) und Output/Streams (MPTS-Modulatoren); die Rail ist auf Input und Output eine Tabelle (aktiv per `aria-current`; Breite ab 64 rem: Input und Output 34 rem, §8; Maintenance: daisyUI-`menu` ohne Karte, siehe `.maint-aside`) — das Feldraster `.rail-detail-field-grid` folgt per Container Query der Kartenbreite: 1 Spalte, auf Input ab 24 rem 2, ab 37,5 rem 3, ab 49,5 rem 4, SPTS-Detail ab 32 rem 2 (nie 3), MPTS-Detail: Stufen wie Input (24 / 37,5 / 49,5 rem), bei 2 Spalten beginnt die IP eine neue Zeile, Rail-Kasten, Detail-Karte und deren Trennlinien mit `border-divider`, ohne Schatten |
| `.signal-params-grid` | Input-Tuner-Detail: Level/MER/BER-Tabelle + Rest-Tabelle, gestapelt (`gap-3`); auf Input per Container Query (Detail-Karte = `container-type: inline-size`) ab 36 rem Kartenbreite 3fr/2fr (`gap-6`), sonst Viewport ab `lg` |
| `.inline-detail-row` / `.row-chevron` / `.detail-actions` / `.multi-headend` | Aufklapp-Detail: Tuner und MPTS-Outputs unter `lg`, SPTS auf allen Breiten (kompakter Block ohne Karte unter `md`): Trägerzeile, Zustands-Chevron, klebender Fuß mit Discard / Apply (`.is-dirty`), Klasse an der Tabelle für die Device-Spalte |
| `.maint-shell` / `.maint-aside` | Maintenance ab 64 rem: Area-Spalte so breit wie die Push-Sidebar (13 rem, bündig am Inhaltsrand, Linie von Header bis Footer); `.maint-shell` streckt den Inhalt dafür auf volle Höhe |
| `.maint-detail` | Maintenance-Pendant zu `.rail-detail-panel` — reine Layout-Hülle (Breite/Flex, kein Padding, keine Karten-Optik), da jedes `<article>` dort selbst eine `.card` ist |
| `.tsp-*` (`-c-name`, `-c-decrypt`) | Zeilen- und Zellen-Helfer der Programmtabellen (SPTS und MPTS sind echte `<table>`s) |
| `.ov-*` (`-mdetail`, `-lcn-*`) | Streams-Tab im Output (`-mdetail`); LCN-Tab-Markup (`-lcn-*`), Namensraum unverändert seit dem Umzug nach Processing |
| `.mpts-cap-bar` / `-fill` | Modulator-Kapazitätsbalken |
| Logo · `.ico` + `ico-*` | Kit-Klassen `axing-logo-on-light`/`-on-dark` (unter `sm` nur das „a“), Kit-Icon-System |
| `--shadow-around` | symmetrischer, primary-getönter Ambient-Halo (S23) |

`tbar()` ist ein JS-Helper in `mip.input.js` (emittiert Tailwind-Markup), **keine** CSS-Klasse.

---

## 8. Pages

Funktional identisch zur v2-Spec; hier nur die aktuelle Struktur.

**Configuration-Navigation:** Die drei Config-Pages (Input, Processing, Output) teilen sich
**eine** mode-abhängige Phasen-Navigation nach Kit „Steps / Phases“ (Karte „N · Titel + Beschreibung“, aktuelle Phase gefüllt `btn-primary`) (`renderConfigTabs` / `CONFIG_TABS` in
`mip.shell.js`), auf jeder Breite sichtbar, Klick navigiert seitenübergreifend via `?sec=`.
Sie sitzt oben auf allen drei Seiten, kein zweites Vorkommen unter dem Inhalt.
Output und Processing tauschen im SPTS-Modus ihren Beschreibungstext. Stattdessen sitzt dort
(erst ab `md`/768 px) `renderStepNav()` (`mip.shell.js`): unter einer `divider`-Linie (32 px über, 16 px unter ihr) 1–3 schlanke
Prev/Next-Kacheln (`.btn.btn-outline.btn-primary`, back linksbündig, forward rechtsbündig), die durch den
Config-Flow leiten — Input→Programs, Processing↔Input/LCN/Output je nach aktivem Sub-Tab,
Output→Processing. Kein `menu` (keine „aktive Auswahl", nur Punkt-zu-Punkt-Navigation).
Processing trägt darunter eine eigene, page-lokale Sub-Nav (`renderTabs`,
`[data-subtabs-host]`, daisyUI-natives `tabs-lift tabs-lg`, Panels als gerahmter Tab-Inhalt statt Karte, unter `sm` volle Breite,
inaktive Tabs 70 % statt 50 %) mit **Programs · LCN**. LCN sitzt bewusst hier (hängt an
Programmauswahl/MPTS-Zuweisung, nicht am Output), nicht auf `outputip.html`. Die SI/PSI-Config
ist **kein eigener Sub-Tab mehr**, sondern lebt auf **Programs**: die „Transport Streams and
Network"-Card (MPTS, oberhalb der Tabs, auch bei LCN sichtbar) plus ein „Advanced settings"-Modal mit EIT / SDT
(beide Modi) und Unreferenced PIDs (nur MPTS). Der Advanced-settings-Trigger ist ein normaler
(nicht `w-full`) Button — in MPTS sitzt er in der Card direkt unter der Network-ID-Zeile,
in SPTS (keine Card) unterhalb der Programmtabelle, linksbündig. `?sec=lcn` löst über
`CONFIG_TABS`' `secAliases` auf den Processing-Tab auf. Die „Sub-Sections"-Spalte unten nennt die `data-sec`-Blöcke je Page.

**Maintenance-Navigation:** bis zu 10 Areas auf der einen `maintenance.html`, flache Liste ohne
Gruppentitel (Rail und Seitenleiste gleich): Gerät · Netzwerk · Ausgangssignal · Daten · CAM ·
CAS · SMARTPortal · Konfigurationsdatei · Lizenzen · Log. Einzige Quelle ist die Maintenance-Gruppe in
`NAV` (`mip.shell.js`), `MAINT_AREAS` leitet sich daraus ab. Grundsatz: Häufig gebrauchte oder
lizenz-/hardwaregebundene Aufgaben sind ein eigener Menüpunkt; der Rest sind Karten einer
**Sammel-Area** (Gerät, Netzwerk, Ausgangssignal, Daten), einspaltig untereinander in einem
`<section data-area>` (`flex flex-col gap-8`). **Ein-/Ausblenden:** ein NAV-Eintrag mit
`feature` erscheint nur, wenn dieses Feature in `FEATURES` (`mip.shell.js`) aktiv ist — CAM ↔ `cam`
(CI-Hardware), CAS ↔ `simulcrypt`. `FEATURES` speist zugleich die Lizenzkarte (alle Features,
Software-Lizenz wie Hardware, *Permanent* / *Not activated*). Area-IDs kurz englisch (`device`,
`network`, `output`, `data`, `cam`, `cas`, `portal`, `config`, `licenses`, `logs`); keine Umleitungen alter
IDs, unbekannte `?area=` fällt auf die erste Area.
Bei mehreren Kopfstellen steht über Area-Spalte und Inhalt die Geräteleiste (`renderHeadendTabs`, daisyUI `tabs-box`, volle Inhaltsbreite, ein Tab je Gerät mit IP in der zweiten Zeile, aktiv Primary; Tabs so breit wie ihr Inhalt, zu schmal für alle: die Leiste scrollt; Wechsel lädt mit `?he=` neu; die Area-Liste folgt dem gewählten Gerät); alle Areas gelten für sie, ausgenommen M3U, LCN-/Streams-CSV und Export/Import der Konfigurationsdatei (ganze Anlage).
`?area=` wählt die Area über daisyUI-`menu`s (`renderMaintenanceAreaTabs`/`MAINT_AREAS`, aktiver Eintrag per `aria-current="page"` im nativen Stil):
unter `lg` ein beim Scrollen klebender Button über den Karten („Wartung: …“, Popover `#maint-area-menu` mit dem Grid `#maint-area-grid`: 1 Spalte, ab `sm` 2, links Gerät bis CAM, rechts der Rest; eine Auswahl schließt es — bewusst keine Karte, damit es als Navigation erkennbar ist), ab `lg` eine Seitenspalte links ohne Karte (`#maint-rail-list` sticky in `.maint-aside`), in Maßen und Einrückung wie die Navigations-Seitenleiste (§7).
Kein Select, kein Breadcrumb. Die Detail-Spalte nutzt `.maint-detail` statt `.rail-detail-panel`, weil jedes `<article>` dort selbst eine `.card` ist. In-Page-Switching über
`<section data-area="…">`; ein Areawechsel verwirft ungespeicherte Änderungen der Karten (Formulare werden aus der gespeicherten Konfiguration neu geladen, ohne Rückfrage); nur CAM hat zusätzlich eine eigene `tabs-lift`-Leiste (`?sec=`
zwischen `<article data-sec="…">`). Jedes `<article>` ist eine eigene `.card` mit `<h3
class="card-title">` + Description. Kein Area-weites H1 — jede Karte trägt ihre eigene
Identität.

| Page | Sub-Sections | Kern |
|---|---|---|
| **Overview** `index.html` | — | Karte „Geräte“ (Zeile je Gerät: Status, SW, Ausgangstyp, Ein-/Ausgänge, Bitrate; Ausgänge bei SPTS nur als Zahl der laufenden Streams, weil es dort keine feste Anzahl gibt (ebenso der Zähler der Karte „Output streams“, sobald SPTS sichtbar ist); keine Summenzeile; folgt der Geräteleiste) mit Befundliste (eine Zeile je Fehlerart ohne Einzelstellen, Link auf die erste; netzweit, `window.siteIssues` in `mip.shell.js`, auch Quelle des Header-Pips: doppeltes Ziel, gleicher Transponder, NIT-Abweichung zwischen MPTS-Geräten, CBR-Überlauf, IP-Last über `MODELS.maxMbps`, Tuner ohne Signal, CAM). Darunter Eingang, Ausgang, CAM (gleicher Transponder = Frequenz und Pol in Warnfarbe + Tooltip): Tuner-Tabelle (Spaltenfilter als Umschalt-Buttons `btn btn-sm btn-ghost` in einer umbrechenden Flex-Zeile, `aria-pressed` + an = `btn-active`), Output-Streams-Tabelle (doppeltes Ziel = gleiche IP und Port bei eingeschalteten Ausgängen, Warnfarbe + Tooltip; Bitrate bei MPTS = Ausgangsrate wie im Mbps-Feld, nicht die Nutzlast), CAM-Slots als Buttons (`btn-soft` success/warning/error mit Status-Wort, leer = disabled, ohne Pip); Tabellen mit `row-hover` und Kopf `base-200`, Deep-Links per `.link`. **Mehrere Kopfstellen:** Geräteleiste über den Karten (`renderHeadendTabs` mit `all: true`: dieselben Tabs wie Maintenance plus „All devices“, Wechsel ohne Neuladen), Spalte „Device“, CAM-Buttons je Kopfstelle; sobald eine SPTS-Kopfstelle sichtbar ist, gelten die SPTS-Spalten; doppelte Ziele über alle Geräte; der Status-Pip zeigt den schlechtesten Zustand |
| **Input** `inputrf.html` | — (Config-Tab „Input") | **Master-Detail mit `<template id="tuner-detail-template">`**: je Auswahl ein Klon, ab `lg`/1024 px rechts neben der Rail (`#desktop-detail-container`; Rail 34 rem, damit dem Detail bei 1024 px mindestens 400 px für die Programmliste bleiben; Chevron am Zeilenende, unter `lg` nach unten/oben, daneben nach rechts; Spalte Device nur bei mehreren Kopfstellen, per Container Query ab 24 rem Listenbreite), darunter als Zeile unter dem Tuner. Beim Laden ist nichts gewählt (Hinweistext; `?tuner=N` öffnet). Zeile erneut klicken oder ✕ schließt; Discard setzt nur die Werte zurück (ohne Rückfrage), der Tuner bleibt offen (unter `lg` ein Block ohne eigene Karte mit Primary-Balken links, ohne ✕; dort heißt der Button ohne Änderungen „Close“ und schließt); bei ungespeicherten Änderungen fragen Zeilenwechsel und ✕ nach. Discard / Apply and scan sitzen im klebenden Fuß der Detail-Karte (keine Action-Bar); während eines Suchlaufs wird Apply zu „Cancel“ mit drehendem Icon und bricht ihn ab (gespeicherte Werte und letztes Ergebnis bleiben). Ein Suchlauf liest die gespeicherte Konfiguration und läuft ohne offene Maske weiter. Die Rail ist eine `table` (Device als `D-1` via `deviceChip`, nur bei mehreren Kopfstellen · Tuner · Freq. · Pol. nur DVB-S · Status als `badge-soft`; Zeile klickbar, aktiv per `aria-current` mit Primary-Rahmen; alle Spalten dreistufig sortierbar, nicht gespeichert: Status nach Dringlichkeit Not locked → Locked → Off, „—“ immer unten, neu sortiert wird nur beim Klick, nicht während eines Suchlaufs; Filter-Button in der Kartenüberschrift; nur bei aktivem Filter darunter die info-getönte Zeile `#tuner-filters` („x of y tuners“ · „Reset“); die selten gebrauchten Filter liegen stets im Dialog, beschriftet (Label oben, `-sm`; „Reset“ und „Close“ im Fuß): Tuner · Freq. (Anfang der Zahl) neben Pol. H/V · Status · Duplikate „Gleicher Transponder“ (`window.transponderKey`: Frequenz, Polarisation, Satellit hinter Schalter, ISI/PLP wie bei einem anderen Tuner, über alle Geräte, aus-Tuner nie) (Tuner in Reihen zu 8; Tuner, Pol., Status und Duplikate als Toggle-Join, erneuter Klick hebt auf); der geöffnete Tuner bleibt immer gelistet, das Gerät wählt die Geräteleiste über der Rail (gemerkt); es gibt nur die Signalzustände Locked · Not locked · Off (`window.isLocked`), schwacher Empfang zeigt sich nur an MER/Pegel und als Log-Warnung; die Spalte „Encrypt“ der Programmlisten (Tuner, MPTS-Ausgang) zeigt wie Processing Text CA/FTA (`svcCryptCell`), nur LCN den CAM-Status-Pip), Zellen mit 0.5 rem vertikalem und 0.25 rem seitlichem Padding, Titel (`text-xl`, ohne Trennlinie) und Container `.rail-detail-body` haben 1 rem seitlichen Innenabstand (Detail-Karte: 1 rem, ab 1024 px 1.5 rem). Detail-Reihenfolge: Kopfzeile (Name · ✕; darunter im Feldraster wie die Felder der Tuner settings Button-Join Off / On (`#tuner-on`; `btn-primary`, gewählt gefüllt, sonst `btn-outline`) und Signaltyp als Select (S/S2/S2X, T/T2, C) mit „DVB standard“ als Label im Feld, ohne Label darüber, bei Off gesperrt; Status + Freq/Pol nur in der Rail, nicht dupliziert) → Tuner settings (eine Überschrift, ein `rail-detail-field-grid` für Cascade- und Transponder-/Channel-Parameter zusammen, Reihenfolge Frequency · Polarization · LNB voltage · LOF · Switch type · SAT system · Userband/Freq · ISI (beginnt stets eine neue Zeile) · PLS mode/code · PLP ID, bei Satellit steht oben ein kleiner neutraler Toggle (`toggle-sm`, ohne Primary) „Enter frequency and polarization manually“ (`mip-tuner-manual`, gemerkt, Standard aus; bewusst neutral, damit er nicht wie der Tuner-Schalter wirkt, und kein Button-Join: zu klobig): aus = SAT-DB lookup als erstes Feld über höchstens zwei Spalten statt Frequency / Polarization, ein = die beiden Felder statt des Lookups) → `Signal parameters` (zwei Tabellen — Level/MER/BER + Rest — via `.signal-params-grid`, nebeneinander ab 36 rem Kartenbreite) / `Programs (n)` stets gestapelt mit Divider → Scan-Strip → Fuß mit den Buttons. Feld-Sichtbarkeit statt Ausgrauen zwischen den Signal-Typen: ISI immer bei DVB-S/S2/S2X sichtbar (unabhängig vom PLS mode), PLP nur DVB-T/T2, LNB-Kaskaden. Im gespeicherten Stand bleibt Off ein Wert von `inputSignal` (das Formular teilt ihn in Off/On + Typ-Select, `signalValue()`) — Ausnahme von der Sichtbarkeits-Regel: die Tuner-settings-Felder bleiben bei Off sichtbar, aber disabled (`<fieldset disabled>`, kaskadiert nativ), gezeigt für den zuletzt gewählten konkreten Typ (`tuner.lastSignalType`) statt zu verschwinden — Auto-Erkennungs-Hinweis bleibt die einzige Ausnahme, die weiterhin ausblendet. Der Typ-Select behält den Typ bei Off; Sichtbarkeit und Sperren aller Felder setzt allein `syncFields()`, ohne Werte zu ändern. Signal-monitor-Panel bleibt bei Off leer; Programs zeigt stattdessen weiter die zuletzt gescannten Services aus dem `mip-tuner-<h>-<n>`-Cache (nicht `cfg.services`, das für Routing-Zwecke geleert bleibt) mit Vermerk „Last scan". **Mehrere Kopfstellen:** eine Rail über alle (bis 64 Zeilen) mit Geräteleiste darüber, Detailtitel „D-2 · Tuner 3“ |
| **Processing** `tsprocessing.html` | `services` (Processing), `lcn` (LCN) | **Seitenkopf:** bei mehreren Geräten die Geräteleiste (`#he-host`, wie auf Maintenance, ohne „All devices“) über den Sub-Tabs; bei gemischten Ausgabetypen steht MPTS/SPTS im Namen, ein Wechsel lädt die Seite neu (Rückfrage bei offenen Änderungen). **Programs:** beide Modi nutzen dieselbe flache `<table>` (`renderMgrid`) über **alle Kopfstellen des jeweiligen Ausgabetyps**, ohne Tuner-Gruppen. SPTS: Checkbox = echte Ausgabe-Auswahl (`s.select`, erst mit Apply wirksam; Kopf „Include in TS output“, Select-all „In den Ausgang“), ein Klick auf den Namen tut nichts, keine MPTS-Spalte/-Buttons, Sortierung nur nach Name (CAM hat den Filter); Geräte-Tabs (daisyUI `tabs-lift`, aktiver Tab Primary) für die Advanced settings oben im Advanced-settings-Modal (bei mehreren Geräten; ein Wechsel lädt die Seite mit `?advanced=1` neu und öffnet das Modal wieder). MPTS: eine flache Tabelle über **alle MPTS-Kopfstellen** (Device (`D-1`) · Tuner · MPTS · Program name · Type · Encrypt (CA/FTA) · CAM · Edit). Spalten: unter `sm` Name, ab `sm` + Tuner und MPTS, ab `md` + HE, CAM, Edit, ab `xl` + Type, Encrypt (darunter als zweite Zeile unter dem Namen); darunter klappt ein Chevron die ausgeblendeten Felder auf (`<template id="program-detail-template">`, Bitrate/SID nur im Edit-Dialog). Tuner intern mit laufender ID; über ihr die Auswahlzeile: „Select all visible" · klickbares Auswahl-Badge („n selected ✕“ leert die ganze Auswahl, auch ausgefilterte Zeilen) · solange nichts gewählt ist ab `xl` ein gedämpfter Hinweis zum Anklicken · „Unassign“ (rot, `disabled` ohne Auswahl; ab zwei zugewiesenen Programmen Bestätigungsdialog in `error` wie der Button — bewusste Abweichung vom Kit: viele Zuweisungen auf einmal) · „Assign T >> M" (jede gewählte Zeile auf M = Tuner-Nummer, erneut = aufheben); unter `md` nur Icon ✕ / „T >> M“ / „M“. **Modulator-Panel** (`#mpts-inline-host`: Titel „MPTS", Erklärtext, je Kachel M · Programmzahl · Bitrate, mit Alias zweizeilig: Alias oben, Zahl und Bitrate darunter): ab `lg` 15-rem-Spalte rechts, darunter als 15-rem-Drawer (`openModDrawer`, Button „MPTS" in der beim Scrollen klebenden Auswahlzeile; unter `lg` steht das Kopfstellen-Select auch in der Karte „Transport Streams and Network"); je MPTS-Kopfstelle ein Block Kacheln mit Zwischentitel (kein eigenes Kopfstellen-Select); ein Klick weist nur Programme dieser Kopfstelle zu bzw. filtert auf sie. **Verarbeitungsmodus** (nur MPTS) = eigene Collapse-Karte `#tsp-modebar` unter „Transport Streams and Network“ (nur auf Programs sichtbar, eigener Fuß mit Discard / Apply wie die Programmkarte), standardmäßig zu (Badge „n nicht Standard“ im Titel, sobald ein Tuner vom Default abweicht), je Tuner ein Join aus Label und Select „T1 + [Default \| Include all \| Transmodulator]“ (je Gerät ein Block, DE: Standard · Alle übernehmen · Transmodulator): **Transmodulator** reicht den ganzen Tuner unverändert (SDT, EIT, PIDs, SSU) an seinen eigenen Modulator Mn, **Include all** schickt alle Programme des Tuners an Mn und baut die Tabellen neu auf, **Default** weist einzeln zu und baut die Tabellen neu auf. Gespeichert als `tuners[n].mode` (`default` \| `all` \| `transmod`), Teil des Programme-Scopes (Apply/Discard der Programmkarte, Änderungszähler `modeChanges`). Ein Tuner mit `all`/`transmod` **materialisiert** `svc.mpts = n` für alle seine Programme (Erzwingung in `MipConfig.complete()`, auch für neue Programme nach einem Suchlauf); andere Seiten bleiben dadurch unverändert. Beim Umschalten entfallen fremde Zuweisungen auf Mn (Toast mit Anzahl). Gesperrt für beide Modi: Zuweisung (MPTS-Zelle zeigt Mn), Auswahl (beide Zellen: Cursor `not-allowed`, Tooltip mit Grund, Klick zeigt ihn als Toast), LCN; zusätzlich nur bei Transmodulator: CAM und der ganze Edit-Dialog. In beiden Modi kommt die LCN aus dem Signal (`sigLcn`, in der Demo vom Suchlauf erzeugt) und ist in der LCN-Liste gesperrt; TSID, ONID und NIT bleiben bearbeitbar. Modulator-Kachel mit Info-Pip oben rechts, als Ziel gesperrt; Tuner-Chip mit Info-Pip; in den Advanced settings sind SDT-/EIT-PID je Tuner und Unreferenced-PID-Zeilen eines Transmodulator-Tuners ausgegraut (Hinweis oben). **Tuner-Filter** = eigene Zeile über der Werkzeugzeile (`#tsp-tunerbar`): unter `sm` ein Select-Look-Button mit Popover-Raster (wie die übrigen Filter), ab `sm` Chips — erste Zeile Beschriftung „Tuner“ + „All“, darunter T1–T8 und T9–T16 als zwei Gruppen (Flex-Wrap, je `basis-[26rem]` wachsend/schrumpfend, überall `gap-1`): bei genug Breite nebeneinander in einer Reihe, sonst je Gruppe eine Reihe (Umbruch nur nach 8 Chips); die Chips einer Gruppe sind gleich breit (`flex-1`, keine feste Breite); Toggle-Verhalten wie `filterTuner`, nicht im Filter-Modal; ein Tuner-Wechsel löscht die Auswahl im Remux-Modus, in Cross Multiplex bleibt sie (Modulator-Panel und Zuweisung nutzen die ganze Auswahl, auch ausgefilterte Zeilen). Das MPTS-Select der Werkzeugzeile heißt „M“ / „M16“. **Werkzeugzeile** (nur Filter, `#tsp-toolbar`; die Programmsuche steht auf allen Breiten im Spaltenkopf „Program name“, auf Programs und LCN, auf LCN erst ab `sm`, `headSearchHtml`, schmal in zweiter Zeile) ist immer sichtbar, kein Ein-/Ausblenden und kein Filter-Button in der Tuner-Zeile. Werkzeugzeile = zweite Zeile der Tabellenkarte (wie LCN): randlose Suche (`input-ghost`) + Filter-Button → Modal; (Programme und LCN:) ab einer Kartenbreite von 58 rem (mit Device-Select: LCN 66 rem; Suche mind. 12 rem, auf Programs 7 rem; **Container-Query** auf der Tabellenkarte, nicht Viewport — eine offene Seitenleiste oder das MPTS-Panel verengt die Karte) stehen statt des Filter-Buttons alle Filter in der Toolbar (darunter nur Suche und Filter-Button; die jeweils wichtigste Auswahl bleibt länger sichtbar: Programme „Auswahl“ bzw. MPTS ab `sm`, LCN-Status ab `md`, per `hideBar` am Filter-Eintrag), als Selects (MPTS, CAM und LCN-Status: Button im Select-Look mit Popover-Raster, Default-Buttons, `{grid,label}` in `renderBarFilters`; im Filter-Modal dieselben Raster direkt) (ohne Label: der „alle“-Eintrag trägt den Spaltennamen (bei Device, Tuner, MPTS, CAM gefolgt von einem deaktivierten Hinweis „Kein Filter“ und einer Trennlinie), die übrigen präfixen ihn, z. B. „Tuner 2“; Device bei mehreren Geräten (in Toolbar-Popover und Filter-Modal „All devices“ plus Toggle-Buttons mit Gerätetyp + IP, `window.deviceButtons` wie auf Input), Tuner, MPTS (Nicht zugewiesen / Zugewiesen / M1–M16) bzw. SPTS Auswahl (Ausgewählt / Nicht ausgewählt), Type (TV | Radio | Daten) und Encrypt (FTA | CA) als Join aus Toggle-Buttons (erneuter Klick hebt auf), CAM (Mit CI / Ohne CI / CI n); alle Filter, die Suche und der Filter-Button in `-sm`, das auf iOS Fokus mit 16 px (kein Safari-Zoom; daisyUI nativ für Input, `input.css` ergänzt Select und File-Input); aktiver Filter = `select-info`, aktive Filter-Toggles und der Filter-Button gefüllt `btn-info`; gleicher Zustand wie Modal und Chips; darunter bleibt der Filter-Button, ab `sm` mit Text, ebenso auf LCN: `mountFilterButton({ textFrom: "sm" })`); darunter in derselben Karte die Chip-Zeile mit „{sichtbar} of {gesamt}". Vierter Modal-Block modusabhängig. Ziel-IP/Port/Protokoll + Stream-State liegen bei SPTS auf dem Output-Tab, nicht hier. MPTS-Zuweisung per Popover am M-Button (4×4-Grid) oder Panel-Mehrfachauswahl; Modulatoren sind farbcodiert, dieselbe Codierung auf M-Zelle und im NIT-Badge. Edit-Dialog-PIDs: in MPTS zeigt „PID aus“ automatisch umgemappte Werte (blau, `pidRemaps`; fixierte und eingetragene behalten ihren Wert), Sperren braucht das Feature `pid-filter` und geht nicht bei PMT, gesperrt = kein Ausgang und kein Fest. CAM-Select gesperrt, solange das Programm nicht am Ausgang ankommt (MPTS: Tooltip „Assign modulator first"). **SI/PSI** (kein eigener Sub-Tab mehr, lebt auf Programs): „Transport Streams and Network"-Card oberhalb der Tabs (MPTS only, collapsible) — zuerst die Per-Modulator-TSID/ONID-Grid, darunter eine Reihe mit Network ID (Auto/Manual-Join) + Network name (je 2 von 4 Spalten); kein NIT-table-version mehr (bei IP-Ausgang nicht nötig). Network ID **Auto** = Remux-Modus: jeder Tuner routet fest auf sein eigenes M{n}, TSID/ONID werden 1:1 vom Tuner-Scan übernommen (kein Transponder konfiguriert → 0/0). **Manual** (1–65535) = Cross-Multiplex-Modus: freie Tuner→Modulator-Zuordnung. Für Zuweisungen zählt nur der gespeicherte Modus. Ein `badge-lg badge-soft badge-info` zeigt den aktiven Modus, darunter rechtsbündig (unter 640 px `w-full`) der „Advanced settings"-Button; in SPTS (keine Card) sitzt derselbe Button unterhalb der Programmtabelle. Im Remux-Modus ist jede MPTS-Zuweisung (Row-Popover, Panel-Bulk-Assign; je Kopfstelle) auf Tuner-N→M-N gesperrt — ein Fehlversuch zeigt das Info-Modal „Cross Multiplex required" statt eines stillen Reroutes. Das Modal öffnet EIT (Tuner-Source-Select in beiden Modi identisch — Default/Tuner N, Hinweistext zum geräteweit geteilten EIT; das Modulator-Ziel-Select ist MPTS-only, in SPTS ist das Ziel implizit „alle aktuell ausgewählten Programme"; SPTS zusätzlich ein „Combined EIT stream"-Block — Checkbox + Destination-IP/Port für ein dediziertes UDP-Multicast mit dem kombinierten EIT aller Output-Programme, Apply deaktiviert bei fehlendem/ungültigem Ziel still) / SDT (beide Modi identisch) + Unreferenced PIDs (nur MPTS). Ungespeicherte SI/PSI-Änderungen zeigt die amberfarbene Linie über dem Fuß der Netzwerk-Karte (`.detail-actions`, `.is-dirty`); `sipsiDirty` fällt in den Programs-Sub-Tab-Pip. **LCN:** unified Liste intern + extern (keine Output-Spalte); Filterleiste wie Programs (gleiche Schwellen wie Programme: Device-Buttons (Popover bzw. im Modal, wie Programs) bei mehreren Geräten, Type- und Encrypt-Join, ein LCN-Status-Select „LCN / Mit LCN / Ohne LCN / Duplikate / Extern / Nicht im Ausgang / Nicht verfügbar“ statt des Filter-Buttons; gemeinsame `renderBarFilters`; Suche, Filter-Button, Optionen und Hinzufügen in `-sm`), Modal mit Device-Buttons (nur bei mehreren Kopfstellen; externe Einträge gehören zu keinem Gerät und fallen dabei heraus) + Type-/Encryption-Join + LCN-Join (All/With LCN/Without LCN, ohne Live-Anzahl — die deckt der „{sichtbar} of {gesamt}"-Zähler unten ab) + vier sich gegenseitig ausschließenden LCN-Status-Checkboxen (Duplicates / External / Not in output / Not available, je Live-Anzahl über den Gesamtbestand). Spalten: Device (ab `md`, nur bei mehreren Kopfstellen, im Details-Modal als Zeile) · LCN · Program name (Schwamm wie in Programs: nimmt den freien Platz, der Text endet nach 20 rem mit Ellipse — Namen haben höchstens 30 Zeichen, rund 290 px) · Type · Encrypt (ab `xl`, darunter als zweite Zeile unter dem Namen). Tuner, Origin und Output stecken pro Zeile nur im Details-Modal. Auswahl per Klick auf die Namenszelle (Shift = Bereich, getönte Zeile); Auswahlzeile über der Tabelle (wie auf Programs): „Select all visible“ (Tri-State) · Auswahl-Count bzw. Hint · Button „Number selected…“ (disabled ohne Auswahl) · Papierkorb (`btn-error`, nimmt die sichtbare Auswahl aus der Liste, der Ausgang läuft weiter; immer mit Rückfrage; externe oder nicht verfügbare Einträge sind danach gelöscht). Das „+“ öffnet „Add program“: oben der Pool entfernter Programme (Suche + Checkboxen, wieder am Listenende ohne Nummer), unten externe Programme; in Programs neu gewählte Programme erscheinen automatisch. M3U hängt nicht an der Liste (alle aktiven Streams, LCN sortiert nur). Eigener Fuß mit Discard / Apply (`#tsp-foot-lcn`) — Clear und Clear LCNs leben im Dialog selbst. Drag&Drop (SortableJS) mit Insert-and-Shift, deaktiviert bei Mehrfachauswahl, Filter oder Suche; MPTS-Kriterium = reine Modulator-Zuweisung (`s.mpts > 0`), SPTS = reine Programmauswahl (`s.select`), beide unabhängig vom Aktiv-/Output-Schalter. Programs (inkl. SI/PSI) und LCN werden getrennt angewendet und verworfen (je Tab ein Fuß); ein Tabwechsel mit offenen Änderungen zeigt ein Warn-Modal („Bleiben“ / „Verwerfen und wechseln“, `beforeChange` von `renderTabs`); ein `.pip-warning` am Tab-Label zeigt, welcher die offene Änderung hat. **Mehrere Kopfstellen:** SPTS-Programs und SI/PSI arbeiten auf der gewählten Kopfstelle, die MPTS-Tabelle zeigt alle; Programme nur auf Modulatoren ihrer Kopfstelle; LCN ist eine gemeinsame Liste über alle (Spalte Device), Apply speichert auch geänderte fremde Kopfstellen |
| **Output** `outputip.html` | `streams` (Output) | Alle Kopfstellen mit Filter; MPTS- (oben) und SPTS-Geräte stehen bei gemischten Modi untereinander. Ausgang + Aktivierung gehören diesem Tab, die Programmauswahl bleibt bei Processing. Doppelte Ziele sind erlaubt, werden über alle Geräte geprüft und nur markiert; blockierend ist allein eine ungültige IP/Port (`input-error`). Fehlt IP oder Port, schaltet Apply den Ausgang mit Toast ab. **Output mode** Off/UDP/RTP: „Off" lässt `proto` im Modell. **MPTS:** Master-Detail wie Input (`<template id="mpts-detail-template">`): ab `lg` zwei getrennte Karten — links die Rail (34 rem wie die Tuner-Rail; klebt, höchstens Fenster − 2rem, scrollt selbst), rechts das Detail in voller Höhe (die Seite scrollt); darunter das Detail als Zeile unter dem Ausgang; nichts vorausgewählt. Rail: Device-Chip (nur bei mehreren Kopfstellen) · Output (`M1`–`M16`) · Destination IP · Dest. Port · Modus als `badge-soft`, reine Anzeige; unter `sm` nur Device · Output (darunter `IP:Port` als zweite Zeile, wie SPTS) · Modus. Detail: Titel (`M1`) → randloses Alias-Feld → Settings (Felder: Modus als Button-Join, Destination IP, Dest. Port, Quellport, Rate (Mbps) als Join) → Auslastung → Programme (Link zu Processing; unter `lg` etwa zehn sichtbar, ab `lg` alle). Discard / Apply je Modulator im klebenden Fuß (Discard setzt wie auf Input nur die Werte zurück, der Ausgang bleibt offen), beim Verlassen Rückfrage bei Änderungen; Quick Settings (ein gemeinsamer Dialog für MPTS und SPTS, `openBatch(type)`; Output mode als Button-Join mit „unchanged“; ungültige Werte blockieren; in „Destination IP“ lässt `*` ein Oktett unverändert, z. B. `*.40.*.*`, dann ist „Sequential“ gesperrt; Maske `___.___.___.___`, die fehlenden Oktette bleiben beim Tippen hinter dem Text stehen, Punkte setzen sich selbst, getippt werden nur Ziffern, Punkt, Komma und `*`, Eingefügtes bleibt stehen, Fehler = `input-error`) speichert bei MPTS sofort, bei SPTS erst mit Apply der Tabelle. Doppelt = gleiche IP und gleicher Port. **SPTS:** ab `md` Tabelle (Device ab `lg` und nur bei mehreren Kopfstellen · Program name · Destination IP · Dest. Port · Output mode · Mbps · Chevron → Aufklapp-Zeile aus `#spts-detail-template`, ohne die in der Zeile vorhandenen Felder; geöffnete Zeile samt Detail auf jeder Breite nur mit Primary-Balken links, ohne Rahmen), Spalte „LCN“ (ab `lg`, sortierbar, ohne LCN unten nach Name, nur sichtbar sobald ein Programm eine LCN hat; nur Ansicht) vor dem Namen, Zeilen direkt editierbar, Klick auf den Namen (Shift = Bereich) wählt Zeilen aus, Quick Settings wirken nur auf die Auswahl (Button sonst disabled); unter `lg` feste Spaltenbreiten (`table-fixed`), damit lange Namen abschneiden statt die Tabelle zu verbreitern. Unter `md` kompakt (`table-fixed`: Name mit Ziel darunter · Modus ab `sm` · Chevron; ohne Checkbox, die Auswahl ist die getönte Zeile), ein Klick auf die Zeile wählt aus, nur der Chevron öffnet `<template id="spts-detail-template">` mit Ziel, Port, Modus und darunter einer umbrechenden Reihe aus Soft-Badges (Device bei mehreren Kopfstellen und unter `lg`, Tuner, Typ, SID, TSID, ONID, Bitrate) samt Processing-Link (ab `md` nur diese Reihe); ein abgelehnter Wert verfällt beim Schließen. Discard / Apply für SPTS im klebenden Fuß der Tabellenkarte (`#ov-spts-foot`, Amber-Linie oben bei Änderungen), keine Action-Bar auf Output. Werkzeugzeile in der SPTS-Tabellenkarte wie Processing: Suche, ab 50 rem Kartenbreite (kein Tuner-Filter; Tuner steht im Detail) Select „Ausgang“ (Popover, eine Spalte: Ohne Adresse/Aus/UDP/RTP, eine Wahl; „Ohne Adresse“ = IP oder Port fehlt, schließt auch „Duplikate: Adresse“ aus) · Select „Duplikate“ (Popover: Name oder Adresse, entweder-oder; Name mehrfach ohne SID, dann nach Name sortiert; Adresse = IP+Port) · Typ-Join, darunter Filter-Button + Modal (Container-Query, gemeinsame `window.barFilters` in `mip.shell.js`); die Geräteleiste bleibt über der Karte (gilt auch für MPTS); darunter die Auswahlzeile („Select all visible“ Tri-State · Auswahl-Count · Button „Quick settings“ für SPTS); bei MPTS sitzt der Quick-settings-Button im Kopf der Rail-Karte „Outputs“.  Combined-EIT-Multicast als read-only Zeile ohne `data-spts`. |
| **Gerät** (Maintenance, `?area=device`) | `info`, `update`, `name`, `cooling`, `password` | Sammel-Area, Karten in dieser Folge: Device info (Identität + Live-Telemetrie in einer `table.table-narrow.table-flat.table-kv`, inkl. live berechneter IP-Ausgangsbitrate) · Update (Firmware-Upload, Platzhalter bis Phase 6) · Device name · Belüftung (`cfg.device.cooling`) · Passwort · Neustart (Confirm (warning) → 10 s Countdown → `index.html`). Je Karte eigenes Apply, keine Action-Bar |
| **Netzwerk** (Maintenance, `?area=network`) | `ethernet`, `snmp`, `neighbors` | Sammel-Area, Karten in dieser Folge: Ethernet (Tabelle mit engen Zeilen, Felder in Default-Größe 40 px; DHCP schaltet abhängige Felder readonly) · SNMP (Agent-off schaltet Felder disabled) · Neighbors (Tabelle aus `MIP_NEIGHBORS`, Button „Manage devices“). Teilt `applyF` mit SMARTPortal und SAP; jede Karte (`article[data-sec]`) prüft und speichert nur ihre eigenen Felder, offene Änderungen irgendeiner Karte lösen beim Verlassen der Seite die Rückfrage aus |
| **Ausgangssignal** (Maintenance, `?area=output`) | `sap` | Sammel-Area: Ausgangstyp (TS-type + TS-packets-per-IP, nur über `Apply and reboot`) · SAP (ein/aus + Intervall, inline Apply, `cfg.output.sap`) |
| **Daten** (Maintenance, `?area=data`) | `docs`, `satdb` | Sammel-Area: Dokumentation = 6 Zeilen Button (Verb + Objekt, ohne Icon, `btn-outline btn-primary`, per Subgrid gleich breit) + Beschreibung (Snapshot der gewählten Kopfstelle, Config-JSON, Streams-CSV, LCN-CSV, M3U — diese drei anlagenweit —, `satip_multicast.txt`) · SAT-DB-Stats + `Update from AXING` |
| **CAM** (Maintenance, `?area=cam`, Feature `cam`) | `services`, `menu`, `log` | Slot-Filter-Select CI 1–6 + Alle (leere Slots disabled), Services mit expandierbaren PID-Rows (Mode Descramble / Pass through / Block, ECM ohne Block), CI-Menu mit Back-Navigation, Log mit Slot-/Level-Filter, als Artikel-Tabs (`tabs-lift` bündig an der Karte wie auf Processing). **Keine Action-Bar** — PID-Mode persistiert per Row |
| **CAS** (Maintenance, `?area=cas`, Feature `simulcrypt`) | — (ein Artikel) | Platzhalter bis Phase 6 |
| **SMARTPortal** (Maintenance, `?area=portal`) | `portal` | Zugangsdaten + Support, inline Apply (Formular mit Netzwerk) |
| **Konfigurationsdatei** (Maintenance, `?area=config`) | `export`, `import`, `clear` | Export/Import der ganzen Anlage (alle Kopfstellen + LCN; die Config-JSON aus Daten nutzt in der Demo dieselbe Exportfunktion) · Löschen (Danger) nur für die gewählte Kopfstelle — eigene `.card`s, einspaltig untereinander. Keine Action-Bar |
| **Lizenzen** (Maintenance, `?area=licenses`) | — (ein Artikel) | Alle Features aus `FEATURES` als `dl.kv-fixed` (`renderLicenses`): *Permanent* `badge-soft badge-success` / *Not activated* `badge-ghost`; Lizenzdatei-Upload |
| **Logs** (Maintenance, `?area=logs`) | — (ein Artikel) | Statisches Demo-Log gemergt mit `getLiveLogs()`, Level-Filter (Info/Warnung/Fehler als unabhängige Toggles, keiner gesetzt = alles), Clear, Download; Cross-Tab-Sync über das `storage`-Event |
| **Help** `help.html` / `help-de.html` | — | Standalone ohne Shell (kein `mip.shell.js`), lädt aber `axing.min.css`/`axing-icons.css` und Kit-`theme-init.js` wie die App-Seiten. Content-Typografie (h2/h3/p/li/ul/code) über schlanke Tag-Selektoren im Page-`<style>`, deren Farb-/Spacing-Werte auf echte DaisyUI-Tokens aliasiert sind (kein eigenes Theme-Token-Duplikat mehr). **Bei UI-Änderungen mitziehen** |

---

## 9. Konventionen & Fallen

**Konventionen**

0. **Prototyp ohne Altlasten:** frei umbenennen und umbauen; keine Umleitungen, Aliase oder Migrationen für alte IDs, Links oder Keys.
1. **Mobile-first** — Media-Queries nur `min-width`.
2. **Basis-Textgröße 1 rem**; `text-sm`/`text-xs` nur für echte Captions/Sub-Zeilen.
3. **Erst AXING UI-Kit, dann DaisyUI-Docs + Source, dann eigenes CSS.** DaisyUIs
   Sublayer-Kaskade ist unintuitiv (S19/S32) — Utility-Improvisation bricht Zustandsregeln.
4. **DaisyUI-5-Konventionen** — `.input`, `.select`, kein `*-bordered`.
5. **Tokens vor Hardcodes** — `bg-base-100`, `text-primary`, `border-divider`.
6. **Keine eigenen `font-size`-Regeln** — Utilities oder `--fs-*`-Tokens. Schriftstufen (`input.css`): Seitentitel 28 px,
   Karten-/Dialogtitel 18 px, Zwischentitel `h4` 16 px, alle 600. Bewusste Abweichung vom Kit (14 px / 600):
   Label über dem Feld 14 px / 500, Label bei Checkbox/Radio/Toggle 16 px / 400 (bei `-sm` 14 px).
7. **Mono für technische Werte** — IP, Frequenz, Bitrate, PID, BER. Ausnahme: die Output-Seite (SPTS und MPTS) läuft komplett in Sans.
8. **Spacing strikt auf der Tailwind-Skala** (0.25-rem-Vielfache, plus die
   Halbschritte 0.125/0.375/0.625/0.875). Keine krummen Werte, keine
   `mt-[64px]`-Arbitraries wo ein Token existiert. Im Zweifel fragen, nicht raten.
9. **Größen:** Alle Controls (Buttons, Eingabefelder, Selects, Checkboxen, File-Inputs, Menüs) sind `-sm` (32 px, 14 px Schrift),
   auch in Tabellen und Dialogen; Tabellenköpfe sind 2.5 rem (Programs und LCN: Fläche `base-200`, volle Schriftfarbe). Normalgröße (daisyUI, 40 px) nur für Navigation (Header, Hauptnav,
   Config-Phasen, Step-Nav) und die Haupt-Aktionen Discard/Apply im klebenden Fuß, die ab `md` `btn-lg` (48 px) sind (Ausnahme: die Kartenfüße von Netzwerk und Verarbeitungsmodus auf Processing bleiben `-sm`); Icon-Buttons in Zeilen `btn-xs`. Einzelne Felder und gestapelte Formulare in
   Cards höchstens `max-w-md`.
10. **Inline-Detail-Row für Edits am Tabellen-Item, Drawer für Aggregat-Reads.**
11. **Discard / Apply im klebenden Fuß der Detail- bzw. Tabellenkarte** (`.detail-actions`), nur wo
    etwas editierbar ist, Reihenfolge `[Discard] [Apply]`. Beide bleiben immer klickbar (kein
    `disabled` je nach Änderungsstatus) — eine amberfarbene Linie oben (`.is-dirty`) zeigt, ob es
    etwas zu speichern gibt.
12. **Pip statt Label** für sprachunabhängige Status-Marker (Bedeutung via `aria-label`/`title`).
13. **Action-Buttons in Cards gehören in `.card-actions`** (Default `justify-start`).
14. **Checkbox/Radio immer `-primary`** (Ausnahme: die neutrale Filter-Checkbox in der Filterzeile der Programmtabelle).
15. **Keine Auto-IP/Port-Vergabe** — der Operator vergibt explizit; Apply deaktiviert
    Streams ohne IP/Port; leere Eingabe = „kein Ziel" → still aus, ungültige Eingabe → sichtbar blockiert.
16. **Header zeigt den Produkt-Typ, der Custom-Name lebt im Footer.**
17. **Code-Kommentare auf Englisch**; CLAUDE.md, Commits und Chat auf Deutsch.
18. **Custom-Components erzeugen keine Tailwind-Variants** — responsive Verhalten
    per `@media` in `input.css` schreiben.
19. **Sub-Section-Tabs scrollfrei halten** — > 6 Tabs bedeutet konsolidieren, nicht scrollen.
20. **Zieladresse heißt „Destination IP"** (Unicast erlaubt), Quell- und Zielport sind getrennt.
21. **Farbe nach Folge**, für Button und Bestätigungsdialog gleich: Primary = normales Speichern,
    Warning = Unterbrechung (Neustart, Import), Error nur, wenn etwas gelöscht wird.
22. **Karten-Rhythmus:** Beschreibung unter dem Titel `text-sm` (14 px) und `mb-4`, Seitenbeschreibung und lange Erklärtexte `max-w-prose text-pretty`, Inhaltsblöcke in einer `flex flex-col gap-4`-Hülle,
    Aktionen `mt-4` in `.card-actions`.
23. **Status nur bei Abweichung markieren; aktiver Filter = Info (blau), nie Warning; Info abgestuft: Soft (`badge-soft badge-info`) für passive Hinweise wie SPTS oder den Zähler „2 of 13“, Solid (`badge-info`, `btn-info`) für aktive Filter-Chips und gesetzte Filter-Toggles** (Warnfarbe, `title`; **nie ein Warndreieck**, ein anderes Icon nur, wenn ausdrücklich gewünscht), Normalwerte bleiben neutral. **Toasts und Alerts tragen keine Icons.**
24. **Tabellen-Interaktion — eine Regel je Zweck.** *Master-Detail-Listen* (Tuner-Rail, MPTS-Rail): Zeilenklick öffnet, Hover-Tönung, aktive Zeile = Primary-Balken links (3 px), nie ein Rahmen. *Programmtabelle Verarbeitung:* die Checkbox ist die Zuweisung (SPTS: Ausgabe-Haken, erst mit Apply wirksam, Beschriftung „In den Ausgang“; MPTS wie LCN: Klick auf die Namenszelle wählt aus (Shift = Bereich), Tönung `bg-primary/10`, keine Checkbox-Spalte; sonst Zeilenklick und Hover entfallen. *LCN und Output (Mehrfachauswahl zum schnellen Bearbeiten):* Klick auf die Namenszelle wählt aus (Shift = Bereich), ausgewählte Zeile = `bg-primary/10`, keine Checkbox-Spalte, kein Hover; Details nur per Chevron bzw. „…“-Button. Hover nur, wo ein Klick etwas auslöst. Geändert (erst mit Apply wirksam) = Amber-Akzent links. Toggles gibt es nicht (sie stehen für sofort wirksam).
25. **Schließen und Abbrechen:** Ein Dialog, der speichert, hat „Abbrechen“ (Ghost) neben der Aktion (Primary). Ein Dialog, der nur anzeigt oder sofort wirkt (Details, Filter, Optionen), hat „Schließen“ als Standard-Button, nie Primary. Text-Buttons ohne Icon. Das ✕ (`btn-ghost btn-sm btn-square`, Icon 16 px) steht nur oben rechts in Detailkarten, Seitenpanel und Fehler-Toast, nie zusätzlich zu „Abbrechen“.
26. **Nähe (Gestalt):** Abstände innerhalb einer Gruppe sind immer kleiner als der Abstand zur Umgebung. Toolbar-/Filterzeilen einer Karte: `py-3` (12 px) je Zeile, `px-4` (Programs, LCN und Output SPTS gleich; Ausnahme: der Aktiv-Filter-Streifen bleibt `px-4 py-1`); innerhalb einer Gruppe (Label ↔ Chips, Chip-Reihen, Chip-Listen) `gap-2` (8 px), zwischen Chips einer Reihe `gap-1`. Innenabstand nie gleich oder größer als das Außenpadding (sonst zerfällt die Gruppe). Neue Zeilen und Listen danach ausrichten, nicht neu abwägen.
27. **Akzent nach Wirkung:** Teal-Outline (`btn-outline btn-primary`) nur für eine Aktion, die Daten ändert, höchstens eine je Bereich (Quick settings, Auswahl nummerieren, Step-Nav); Downloads und das SAT-DB-Update sind `btn-soft btn-primary`, wichtige Einzelaktionen (Gerät hinzufügen, Manage devices) solid `btn-primary`. Anzeige- und Hilfsbuttons (Filter, Zahnrad, Plus) und Bedien-/Filter-Umschalter (Drag-Modus, Typ) sind neutral; aktiv = `btn-active`. Umschalter für einen Gerätezustand sind Button-Joins, gewählt gefüllt, die anderen `btn-outline`: `btn-primary` bei Off/On im Tuner-Detail, TS-Typ (SPTS/MPTS) und Ausgabemodus, `btn-secondary` bei LNB-Spannung und Polarisation. Rot (`btn-error`) bei Aktionen, die viele Zuweisungen oder Daten entfernen; ein Bestätigungsdialog trägt dann dieselbe Farbe.

**Fallen** — S15–S49, stabile IDs (Code-Kommentare verweisen darauf) → ausgelagert nach
[docs/FALLEN.md](docs/FALLEN.md).

---

## 10. Offene Punkte

- [ ] Offene Punkte aus dem Code-Review: [docs/REVIEW_OFFEN.md](docs/REVIEW_OFFEN.md)
- [ ] v2-Call-Sites von `confirmDialog` vollständig auf `await` migrieren
- [ ] `manifest.webmanifest` validieren
- [ ] Cross-Browser-Smoke-Test (Chromium, Firefox, Safari)
- [ ] Light-/Dark-Visual-Audit über alle Pages
- [ ] ARIA-Audit (Drawer, Modals, Tabs) + Focus-Trap-Verifikation
- [ ] Performance-Profil bei 200+ Programmen
- [ ] **Phase 6 — echte API** (ersetzt werden `mip.mock.js` und `scanTuner` in `mip.input.js`): REST/WebSocket-Endpoints, Live-Signalwerte,
      CSRF/Auth/Session, Zugriff auf weitere Kopfstellen (Anmeldung, CORS), CAS-Konfiguration, Firmware-/Lizenz-Upload, Passwort-Persistenz

---

## 11. Referenzen

- Repository: https://github.com/Andy-Kron/MIP-GUI (privat, Remote `origin`, Branch `main`)
- AXING UI-Kit (Foundation): `../AXING-UI-Kit/` (Regeln: `design/DESIGN.md`)
- MIP_v2 (funktionale Vorlage): `../MIP_v2/`
- Tailwind 4 — https://tailwindcss.com/docs · DaisyUI 5 — https://daisyui.com/docs
- Tabler Icons (Stil-Vorbild für `axing-icons.css`) — https://tabler-icons.io

## 12. Arbeitsmodus

[SYSTEM: TOKEN-SAVING PLAN MODE]
Du operierst ab sofort im "Einfachen Plan-Modus". Dein Hauptziel ist maximale Token-Effizienz.

STRIKTE REGELN FÜR DIE AUSFÜHRUNG:
1. Keine automatischen Subagenten: Starte unter keinen Umständen 'subagent-driven-development' oder autonome Sub-Instanzen.
2. Keine iterativen Schleifen: Führe keine automatischen Korrektur- oder Test-Schleifen (Auto-TDD) durch.
3. Nur Text-Output: Erstelle bei Anfragen zuerst NUR einen strukturierten, textbasierten Ablaufplan. Generiere noch keinen Code, es sei denn, ich fordere dich explizit dazu auf.
4. Stop-and-Wait: Halte nach der Erstellung des Plans sofort an und warte auf meine Freigabe oder Korrektur.
5. Minimale Skill-Nutzung: Verwende Skills (wie write-file oder execute-command) NIEMALS automatisch, sondern schlage deren Nutzung nur kurz im Plan vor.
Antworte mit "Einfacher Plan-Modus aktiv", um zu bestätigen.

## 13. Sessionende
Wenn ich "session beenden" oder "session ende" schreibe:
1. Prüfe anhand von `git status`/`git diff`, was von Folgendem für diese Session
   tatsächlich nötig ist:
   - **CLAUDE.md** — ist ein Ist-Zustand aus dieser Session veraltet (§0)?
   - **Version** — wurde JS/CSS/`de.json` geändert und fehlt `npm run bump` (§2)?
   - **help.html** — betreffen die Änderungen sichtbare UI (§8)?
   - **CHANGELOG.md** — fehlt ein Eintrag für diese Session (§0 Regel 2, max. 5 Zeilen)?
   - **dist/** — wurden ausgelieferte Dateien geändert? Dann nach dem Commit `npm run deploy:pack`.
2. Melde mir kurz, welche der obigen Punkte nötig sind (und welche nicht) —
   ohne Rückfrage weiterzumachen.
3. Führe nur die tatsächlich nötigen Schritte aus.
4. Committe — nur wenn es etwas zu committen gibt.
5. Liste kurz die ausgeführten Schritte auf.