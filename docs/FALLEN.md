# Fallen — AXING MIP 16-06 Web UI v5

Ausgelagert aus [CLAUDE.md](../CLAUDE.md) §9 (500-Zeilen-Grenze, §0 Regel 5).
IDs bleiben stabil, weil Code-Kommentare darauf verweisen.

- **S15** — Tailwind sieht nur literale Klassennamen. Template-Literale wie
  `` `alert-${variant}` `` müssen über `@source inline(...)` gesafelistet werden.
- **S16** — DaisyUIs `.table` ist `table-layout: auto`; `w-*` ist nur ein Hint.
- **S16a** — Sticky-`<thead>` braucht die Regel am `<th>` mit eigenem Background;
  `overflow-x: auto` auf einem Ancestor bricht den Sticky-Anker; Card daher
  `overflow-clip` (kein Scroll-Container), Wrapper `md:`/`lg:overflow-visible`.
- **S17** — 36-px-Form-Höhe via `:not()`-Kette außerhalb aller `@layer`; Varianten
  (`btn-xs`, `btn-sm`, …) sind ausgenommen und funktionieren normal weiter.
- **S18** — Tailwind koppelt font-size und line-height in Paaren (`text-sm` = 20 px,
  nicht 21 px); `.tabs-box` hat 0.25 rem Padding rundum, sichtbare Höhe = `--tab-height` + 8 px.
- **S19** — Display-Utilities auf einem Popover-Root schlagen DaisyUIs
  `display:none`-Close-State → Popover ist unsichtbar, aber klickbar.
  Layout in einen inneren Wrapper verlagern oder `.menu` auf den Root.
- **S20** — Gecachter State ist ein Hint, nie Wahrheit. Vor jeder State-Entscheidung
  gegen die Live-Quelle prüfen. Symptom: „erster Klick tut nichts".
- **S21** — `@layer utilities` schlägt `[hidden]` aus `@layer base`: ein Element mit
  `flex`/`inline-flex` **und** `hidden` bleibt sichtbar. Display-Utility auf einen inneren Wrapper.
- **S23** — Gerichtete Drop-Shadows werden am Viewport-Rand weggeclippt;
  sticky/floating Surfaces brauchen einen symmetrischen `0 0 …`-Halo.
- **S24** — `*-soft *-neutral` ist im Dark-Mode unleserlich, weil `--color-neutral`
  theme-unabhängig dunkel ist. Für neutrale Badges `badge-ghost`.
- **S25** — Sticky-Element mit Border + Rounded-Corners direkt unter einem anderen
  fixierten/sticky Element zeigt am Join eine Doppellinie; leichter Überlapp
  maskiert Border und Ecke.
- **S26** — JS-gesteuerte Sichtbarkeit ohne `matchMedia`-Listener desynct beim Resize:
  Controls bleiben im Init-Zustand hängen.
- **S27** — `.card-body` ist Flex-Column mit `align-items: stretch` → direkt darin
  sitzende Buttons werden bannerbreit. Lösung: `.card-actions`.
- **S28** — `table-fixed` + colspan-Detail-Row lässt Chrome die Spaltenbreiten
  umverteilen; für solche Tabellen `table-auto`.
- **S29** — Truncate in `table-auto` braucht `max-w-0` am `<td>` plus
  Preferred-Width am `<th>`; innerer Container `truncate` (im Flex zusätzlich `min-w-0`).
- **S30** — `translatePage()` läuft einmal beim Load. Jeder danach injizierte Subtree
  mit `data-i18n*` braucht `translatePage(subtree)` — sonst bleiben Labels englisch.
- **S31** — `inline-flex` mit umbrechendem Text wächst in die Höhe statt die Spalte
  zu pushen; `whitespace-nowrap` auf den Wrapper.
- **S32** — DaisyUIs `.tooltip` setzt unlayered `display: inline-block` und killt das
  `max-w-0`-Truncate-Pattern. In Tabellenzellen natives `title` verwenden.
- **S33** — Popover-Positionierung läuft über CSS Anchor Positioning
  (`anchor-name`/`position-anchor`, DaisyUIs `.dropdown`-CSS macht den Rest) —
  kein JS-Fixed-Fallback mehr, seit Firefox (147+) und Safari (26+) das
  unterstützen. Bei mehreren Triggern für ein Popover (z. B. MPTS-Zuweisung)
  `anchor-name` nur beim Trigger-Wechsel verschieben, nie beim Schließen —
  DaisyUIs Close fadet ~200 ms, ein währenddessen unauflösbarer Anchor lässt
  `position: fixed` an den Viewport-Ursprung springen — auch wenn eine Pick-Aktion im Popover (`pickMptsAssign`) vorher `renderTable()` auslöst und den Trigger-Knoten ersetzt; `setMptsAnchor()` danach auf den frischen Knoten erneut anwenden.
- **S34** — Table-Size-Overrides mit Descendant-Combinator greifen in verschachtelte
  Tabellen durch; immer Direct-Child (`.table > :not(thead,tfoot) > tr`).
- **S35** — `position: sticky` in einem Flex-Row-Parent mit `align-items: stretch` tut
  nichts: das Element wird auf die Höhe des höheren Geschwisters gedehnt und hat damit
  nichts, wogegen es „sticken" könnte. Parent auf `align-items: flex-start`.
- **S36** — Der `<select>`-Fallback eines Rail+Detail-Layouts (`.rail-detail-select`,
  nur < 36 rem sichtbar) darf weder Kind der Detail-Karte sein (erbt sonst deren
  Border/Padding, obwohl er als eigenständiges Steuerelement wirken soll) noch
  einfach als Flex-Item in den Rail+Detail-Row-Container (`.rail-detail-md`/`#ov-mgrid`)
  gehängt werden: der bleibt `display:flex` unabhängig vom Viewport — nur
  `.rail-detail-rail` selbst versteckt sich < 36 rem, also läge das Select bei < 36 rem
  neben statt über der (dann einzigen) Detail-Karte. Select als eigenständiges
  Geschwister-Element **vor** dem gesamten Row-Container platzieren.
- **S37** — `display:contents` auf dem Elternelement von Flex-Items bricht `flex-wrap`
  in Chromium/WebKit: die Kinder zählen zwar als Flex-Items, die Wrap-Berechnung
  ignoriert sie aber — sie laufen über den Container hinaus statt umzubrechen.
  Kein CSS-Fix möglich (das Element selbst hat keine Box). Statt eines
  `.contents`-Re-Render-Wrappers die dynamischen Items per Marker-Attribut
  (`data-*`) entfernen/neu einfügen und als echte Geschwister direkt neben das
  statische Element hängen (`insertAdjacentHTML` an einem stabilen Anchor).
- **S38** — Tailwinds Content-Scanner erkennt eine Arbitrary-Value-Klasse nicht,
  wenn sie in einem JS-Template-Literal direkt (ohne Trennzeichen) auf `${…}`
  trifft, z. B. `` `min-w-[10rem]${cond ? …}` ``. Kein Build-Fehler, die Klasse
  fehlt einfach lautlos im Output. Immer ein Leerzeichen/Quote zwischen der
  letzten Arbitrary-Value-Klasse und der Interpolation lassen.
- **S39** — DaisyUI setzt bei einem `disabled`/`[disabled]` `.join-item` pauschal
  `border-width` rechts auf `0` (Annahme: das nächste Geschwister deckt die
  Nahtstelle mit seinem linken Rand ab). Ist das deaktivierte Item das letzte
  im Join, fehlt dadurch die äußere rechte Kante komplett. Fix: eigene Regel
  `.join-item:last-child:is(:disabled,[disabled]) { border-width: var(--border) }`.
  Separat davon setzt DaisyUI bei `disabled` außerdem `border-color` auf
  `--color-base-200` (= eigene Hintergrundfarbe) — Rahmen wirkt dadurch
  komplett unsichtbar statt nur deaktiviert; Override behält `--input-color`,
  nur mit `color-mix(…, 50%, transparent)` abgedunkelt.
- **S40** — DaisyUIs `.tabs-box` hat `background-color: var(--color-base-200)` —
  sitzt die Leiste direkt auf `<body class="bg-base-200">` (kein Card-Wrapper
  dazwischen), ist die Box unsichtbar; nur die aktive Pille + Text-Dimming
  fallen auf. Fix ist `bg-base-300` auf dem `.tabs-box`-Element selbst
  (`.mip-quicknav` macht das schon, `renderTabs()` setzt es automatisch bei
  `variant: "tabs-box"`). Symptom: „Klasse steht im Markup, aber nichts
  sichtbar verändert" — kein Cache-/Build-Problem, keine fehlende Utility-
  Klasse im Minify-Output.
- **S41** — DaisyUI 5.5.19 kompiliert für `.btn-soft` nur `:hover`/`:active`-
  `--btn-fg`-Overrides, keinen Idle-State (anders als `.btn-outline`/`.btn-dash`/
  `.btn-ghost`, die alle einen haben). Ein bloßes `.btn-soft.btn-primary` fällt
  im Ruhezustand auf `.btn-primary`s Solid-Fill-`--btn-fg`
  (`--color-primary-content`, nahezu weiß) zurück — unlesbar auf dem
  Soft-Tint-Hintergrund in Light Mode. Fix: `--btn-fg: var(--btn-color, …)`
  explizit im projekteigenen `.btn-soft`-Block setzen (input.css).
- **S42** — Ein unconditioniertes `col-span-2` auf einem Grid-Item zwingt CSS
  Grid dazu, eine **implizite** 2. Spalte zu erzeugen — selbst wenn der
  Container nur 1 explizite Spalte hat (`grid-template-columns: repeat(1, …)`).
  Andere, nicht explizit platzierte Items fließen dann per Sparse-Auto-Placement
  in beide Spalten (explizit `1fr` + implizit `auto`-sizing → ungleiche
  Spaltenbreiten). Symptom: ein „1 Spalte, ab `sm:` 2 Spalten"-Grid zeigt schon
  unterhalb des Breakpoints 2 (ungleich breite) Spalten, obwohl `sm:grid-cols-2`
  nachweislich nicht matched. Fix: den Span ebenfalls responsiv gatten
  (`sm:col-span-2` statt `col-span-2`).
- **S43** — Ein Feld-Rename in JS-Code (z. B. `sig.cnr` → `sig.mer`) migriert nicht
  automatisch bereits persistierte `localStorage`-Daten (`mip-tuner-N`-Scan-Cache):
  alte Einträge tragen weiter den alten Key, der neue Lesepfad findet `undefined` →
  `NaN`/leerer Wert. Symptom betrifft nur zuvor gespeicherte Daten, ein frischer
  Schreibvorgang (Rescan) ist sofort korrekt. Fix ist kein Migrations-Skript,
  sondern ein Lese-Fallback am Zugriffspunkt (`sig.mer != null ? sig.mer : sig.cnr`),
  der sich selbst erledigt, sobald neu geschrieben wird.
- **S44** — `deepMerge(DEFAULTS, gespeichert)` reicht fehlende Zweige **per Referenz**
  durch. Solange nur eine Konfiguration geladen ist, fällt das nicht auf; mit mehreren
  Kopfstellen schreiben Änderungen an `tuners`/`services` in ein gemeinsames Objekt und
  springen auf andere Geräte. Fix: immer gegen eine frische Kopie von `DEFAULTS` mischen.
- **S45** — daisyUI gibt `.table` ein `min-width: max-content`. `table-fixed` allein macht
  eine Tabelle deshalb nicht schmaler als ihr längster Inhalt; dazu `min-width: 0` setzen.
- **S46** — iOS Safari springt nach oben, wenn eine große Tabelle per `innerHTML` neu
  gebaut wird: Die Scrollposition wird auf das Ende der Seite **ohne** Tabelle gekürzt,
  auch wenn die Seite danach gleich hoch ist. Am iPhone gemessen; Chromium und
  Playwright-WebKit unter Windows zeigen es nicht. `min-height` auf dem Wrapper hilft
  **nicht** (am iPad geprüft). Auch das Austauschen vieler Zeilen
  nacheinander springt (eine nicht). Tabellenzeilen deshalb immer über `window.patchRows`
  schreiben: Es gleicht die vorhandenen Zeilen an, Elemente bleiben stehen. Messen:
  [IOS_TEST.md](IOS_TEST.md).
- **S47** — Ein Flex-Item mit `margin-inline: auto` (`.shell-row` im Body) schrumpft ohne Breite
  auf seinen Inhalt. Die Shell sitzt dann je nach Seiteninhalt anders (auf Maintenance 6 px
  Versatz zwischen offener und geschlossener Sidebar). Fix: `width: 100%` dazu.
- **S48** — Safari gibt einem angeklickten Button keinen Fokus. Das zuletzt benutzte Feld bleibt
  `document.activeElement`, und ein Neuzeichnen, das das aktive Feld schont, lässt den alten Wert
  stehen (nach Apply/Discard). Fix: vor dem Neuzeichnen `blur()`.
- **S49** — `vh` zählt auf iOS Safari den Bereich hinter den Browserleisten mit: Ein Dialog mit
  `max-h-[96vh]` ragt oben und unten aus dem sichtbaren Bild, die Buttons sind unerreichbar. Fix:
  `max-h-[calc(100dvh-2rem)]` und die Aktionsleiste `sticky` am unteren Rand der Box.
