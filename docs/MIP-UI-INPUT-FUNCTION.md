# MIP 16-06 — Input-Seite: Funktionsbeschreibung

Prioritäten (Abschnitt 0), Funktionsbeschreibung (Abschnitte 1–12) und Seitenaufbau (Abschnitt 13, ohne Farben und Schriften). Auf der Input-Seite wird jeder der **16 Tuner** einzeln konfiguriert, gespeichert und gescannt.

---

## 0. Prioritäten (Gewichtung für das Layout)

Vorgabe für jedes neue Layout: Je kleiner die Zahl, desto wichtiger die Information. Bei wenig Platz fällt zuerst Prio 4 weg, zuletzt Prio 2. **Prio 1 ist immer sichtbar.**

| Prio | Sichtbarkeit | Inhalt | Gilt für |
|---|---|---|---|
| **1** | **immer sichtbar** | Tuner N (Name) · Status · Frequency · Polarization · Schaltflächen **Apply and scan** und **Discard** | Frequency bei allen Eingangssignalen, Polarization nur DVB-S |
| **2** | sichtbar, wenn Platz vorhanden | **Ein/Aus** des Tuners · LOF Low/High · LNB voltage · Switch type | LOF, LNB voltage, Switch type nur DVB-S/S2/S2X |
| **3** | wenn Platz vorhanden | alle übrigen Eingabefelder: ISI · PLS mode/code · PLP ID · SAT system · User band/frequency · SAT-DB lookup | je nach Signaltyp und Switch type (siehe 4. und 5.) |
| **4** | nachrangig | **Signaltyp** (DVB-S/S2/S2X · DVB-T/T2 · DVB-C) · Signal parameters · Programs | Signal parameters und Programs für alle aktiven Tuner |

Das Feld *Input signal* ist **aufgeteilt**: *Ein/Aus* (Prio 2, Buttons Off/On) und *Signaltyp* (Prio 4, Auswahl mit drei Typen) sind getrennte Bedienelemente. Der Signaltyp bleibt auch bei ausgeschaltetem Tuner gespeichert und wird beim Einschalten wieder verwendet (siehe 3.1).

Hinweise zur Zuordnung:
- „Status“ ist der Zustand des Tuners (Locked / Weak signal / No lock / Off bzw. nie gescannt), im aktuellen Layout der Status-Punkt der Tunerliste. Die Tunerliste zeigt damit alle Prio-1-Angaben (Tuner, Status, Frequency, Polarization) für alle 16 Tuner zugleich.
- SAT system und User band/frequency erscheinen nur zusammen mit dem Switch type (Prio 2), zählen aber als „übrige Eingabefelder“ und haben damit Prio 3.
- Der Signaltyp bestimmt, welche Felder es gibt (Abschnitt 4), hat aber nur Prio 4. Bei Platzmangel bleibt er verborgen, die Felder des zuletzt gewählten Typs bleiben gültig.
- Es bleiben drei Signaltypen: DVB-S/S2/S2X, DVB-T/T2 (gemeinsamer Typ) und DVB-C.

---

## 1. Grundablauf

1. Tuner auswählen.
2. Tuner mit **On** einschalten und das Eingangssignal (*Input signal*) wählen. Danach erscheinen die passenden Felder.
3. Felder ausfüllen. Ab der ersten Änderung gilt der Tuner als „geändert“; die untere Aktionsleiste erhält einen gelben Rahmen (siehe 13.5). Einen Text dazu gibt es nicht.
4. **Apply and scan** speichert den Tuner und startet den Scan.
   **Discard** verwirft die Änderungen und stellt den gespeicherten Stand wieder her.
5. Nach dem Scan stehen unten **Signal parameters** und **Programs** des Tuners.

Pro Tuner gilt: Es gibt immer nur **einen** gespeicherten Stand. Apply/Discard wirken nur auf den gerade gewählten Tuner.

---

## 2. Tuner auswählen

- Es gibt 16 Tuner (Tuner 1–16). Jeder Eintrag zeigt:
  - einen **Status-Punkt**,
  - den Namen („Tuner N“),
  - eine **Kurzangabe der Frequenz**: bei DVB-S „Frequenz + Polarisation“ (z. B. `11347 V`), bei DVB-T/T2 und DVB-C nur die Frequenz. Ohne Frequenz erscheint „—“.
- Bedeutung des Status-Punkts:

  | Zustand | Punkt |
  |---|---|
  | Eingangssignal *Off* | neutral, Eintrag abgeblendet |
  | Letzter Scan: *Locked* | grün |
  | Letzter Scan: *Weak signal* | gelb |
  | Aktiv, aber noch nie gescannt oder *No lock* | rot |

- Die Seite lässt sich per URL direkt auf einen Tuner öffnen.
- **Tunerwechsel mit ungespeicherten Änderungen (Soll-Verhalten):** Die Seite fragt vor dem Wechsel nach („Ungespeicherte Änderungen verwerfen?“). Erst nach Bestätigung wird gewechselt und der Entwurf verworfen. *(Der aktuelle Prototyp verwirft ohne Rückfrage — hier ist die Rückfrage zu ergänzen.)*

---

## 3. Ein/Aus und Input signal

Zwei getrennte Bedienelemente pro Tuner:

- **Tuner:** zwei Buttons als Gruppe, **Off** und **On** (genau einer ist aktiv, aktiv = On ist hervorgehoben).
- **Input signal:** Auswahlfeld mit drei Typen. Das Feld ist nur bei *On* bedienbar, bei *Off* gesperrt.

| Typ | Bedeutung |
|---|---|
| **DVB-S/S2/S2X** | Satellit |
| **DVB-T/T2** | Terrestrisch |
| **DVB-C** | Kabel |

Im gespeicherten Stand bleibt *Off* ein eigener Wert des Eingangssignals; der zuletzt gewählte Typ wird zusätzlich als „letzter Typ“ gehalten.

### 3.1 Verhalten bei *Off*

- Die Tuner-Felder bleiben **sichtbar, aber gesperrt**. Sie zeigen die Felder des **zuletzt gewählten konkreten Typs** mit den gespeicherten Werten (damit beim Wiedereinschalten nichts verloren geht).
- Der Hinweistext zu automatisch erkannten Parametern wird ausgeblendet.
- **Signal parameters** sind leer (Werte „—“, abgeblendet).
- **Programs** zeigt weiter die Liste des letzten Scans, gekennzeichnet mit „Last scan — tuner disabled“.
- **Apply** speichert nur *Off*, meldet „Tuner N disabled“ und scannt nicht. Die Frequenz wird dabei nicht geprüft.
- Wird im Formular zwischen *Off* und *On* gewechselt, merkt sich die Seite den zuletzt gewählten Typ bis zum Apply.

---

## 4. Tuner settings: welches Feld wann sichtbar ist

### 4.1 Übersicht nach Eingangssignal

| Feld | DVB-S/S2/S2X | DVB-T/T2 | DVB-C |
|---|:---:|:---:|:---:|
| Frequency (MHz) | ✓ | ✓ | ✓ |
| Polarization | ✓ | – | – |
| LOF Low/High (MHz) | ✓ | – | – |
| LNB voltage | ✓ | – | – |
| ISI (Stream ID) | ✓ | – | – |
| PLS mode / code | ✓ | – | – |
| PLP ID | – | ✓ | – |
| Switch type | ✓ | – | – |
| SAT system | ✓ *(abhängig vom Switch type)* | – | – |
| User band / frequency | ✓ *(abhängig vom Switch type)* | – | – |
| SAT-DB lookup | ✓ | – | – |
| Hinweis „Restliche Parameter werden beim Scan automatisch erkannt“ | – | ✓ | ✓ |

Bei DVB-T/T2 und DVB-C gibt der Nutzer also nur Frequenz (bei T/T2 zusätzlich PLP ID) an. Symbolrate, Modulation, TSID und ONID ermittelt der Scan selbst.

### 4.2 Feldbeschreibungen

| Feld | Eingabe | Bereich / Standard | Hinweis |
|---|---|---|---|
| **Frequency (MHz)** | Zahl, Pflichtfeld | DVB-S: **5000–18000**; DVB-T/T2 und DVB-C: **100–1800** | Bereich ändert sich mit dem Eingangssignal (siehe 6.) |
| **Polarization** | Auswahl | Horizontal / Vertical | wird auch vom SAT-DB-Lookup gesetzt |
| **LOF Low/High (MHz)** | zwei Zahlen | Standard **9750 / 10600** | gilt für alle Switch types |
| **LNB voltage** | Auswahl | On / Off | |
| **ISI (Stream ID)** | Zahl | **0–255**, Standard 0 | nur Satellit |
| **PLS mode** | Auswahl | None / Root / Gold | |
| **PLS code** | Zahl | **0–262143**, Standard 0 | **gesperrt, solange PLS mode = None** |
| **PLP ID** | Zahl | **0–255**, Standard 0 | nur DVB-T/T2 |

---

## 5. Switch type (nur DVB-S/S2/S2X)

Der Switch type beschreibt, wie der Tuner an LNB bzw. Multischalter angeschlossen ist. Er bestimmt, ob die Felder **SAT system** und **User band / frequency** erscheinen und welche Werte sie anbieten.

### 5.1 Übersicht

| Switch type | SAT system | User band / frequency |
|---|---|---|
| **Legacy (LNB)** | – | – |
| **DiSEqC** | ✓, Auswahl **1–4** | – |
| **Unicable 1 (AXING)** | ✓, Auswahl **1–2** | ✓, UB **1–8**, Frequenz berechnet, **nicht editierbar** |
| **Unicable 2 (AXING)** | ✓, Auswahl **1–4** | ✓, UB **1–24**, Frequenz berechnet, **nicht editierbar** |
| **Unicable 2 (Sky Italia)** | ✓, Auswahl **1–4** | ✓, UB **1–16**, Frequenz aus fester Tabelle, **nicht editierbar** |
| **Unicable (custom)** | ✓, Auswahl **1–4** | ✓, UB **1–32**, Frequenz aus Inverto-Tabelle vorbelegt, **editierbar** |

### 5.2 Verhalten je Option

**Legacy (LNB)**
Klassischer Anschluss ohne Umschaltung. Keine zusätzlichen Felder.

**DiSEqC**
Neu erscheint **SAT system** (Position 1–4: welcher Satellit bzw. welche LNB-Position am Umschalter angesteuert wird). Keine User-band-Felder.

**Unicable 1 (AXING)** *(EN 50494)*
- **SAT system**: 1–2.
- **User band / frequency**: zwei Felder nebeneinander. Links die User-Band-Nummer **UB 1–8**, rechts die zugehörige **UB-Frequenz**.
- Die Frequenz wird automatisch berechnet: **975 + (UB − 1) · 50 MHz**. Das Frequenzfeld ist schreibgeschützt.

**Unicable 2 (AXING)** *(EN 50607)*
- **SAT system**: 1–4.
- **UB 1–24**, Frequenz nach derselben Formel **975 + (UB − 1) · 50 MHz**, schreibgeschützt.

**Unicable 2 (Sky Italia)**
- **SAT system**: 1–4. **UB 1–16**.
- Die Frequenz folgt **nicht** der Formel, sondern einer festen Tabelle (UB1…UB16): 1210, 1420, 1680, 2040, 985, 1050, 1115, 1275, 1340, 1485, 1550, 1615, 1745, 1810, 1875, 1940 MHz. Das Feld ist schreibgeschützt.

**Unicable (custom)**
- **SAT system**: 1–4. **UB 1–32**.
- Bei Wahl eines UB wird die Frequenz mit dem Standard der Inverto-Unicable-II-Tabelle **vorbelegt** (z. B. UB1 = 1210, UB2 = 1420, UB5 = 984 …). Das Feld ist **editierbar**, weil andere Multischalter abweichende Frequenzen verwenden.
- Wichtig: Ein erneuter Wechsel der UB-Nummer überschreibt eine zuvor manuell eingegebene Frequenz wieder mit dem Tabellenwert.

### 5.3 Wechsel zwischen Switch types

- Die Felder SAT system und UB werden bei jedem Wechsel neu aufgebaut.
- **Behalten** wird eine bereits gewählte SAT-system- bzw. UB-Nummer, **wenn sie im neuen Typ noch gültig ist** (z. B. UB 12 bleibt bei Wechsel von „Unicable 2 (AXING)“ zu „Sky Italia“, fällt bei Wechsel zu „Unicable 1“ auf **1** zurück, weil dort nur 1–8 existieren). Ist der alte Wert zu groß, wird 1 gesetzt.
- Wechsel zu **Legacy** blendet SAT system und User band aus (gespeicherte Werte bleiben im Formular erhalten, werden aber nicht angezeigt).
- Die Felder LOF, LNB voltage, Polarization, ISI und PLS sind **von allen Switch types unabhängig** und bleiben immer sichtbar.

---

## 6. Frequenzprüfung

- Der erlaubte Bereich hängt vom Eingangssignal ab (DVB-S 5000–18000 MHz, sonst 100–1800 MHz).
- Beim Tippen prüft die Seite laufend und markiert einen Wert außerhalb des Bereichs bzw. ein leeres Feld als fehlerhaft.
- Beim **Wechsel des Eingangssignals** wird der Bereich nur neu gesetzt; die Seite zeigt dabei **keinen** neuen Fehler an.
- Bei **Apply and scan** gilt: Ist die Frequenz ungültig, erscheint die Warnung „Frequency out of range for selected input type“, das Feld erhält den Fokus, und es wird **nichts gespeichert und nicht gescannt**.
- Bei *Off* entfällt die Prüfung.

---

## 7. SAT-DB lookup (nur DVB-S/S2/S2X)

Ein Suchfeld, mit dem Frequenz und Polarisation aus der mitgelieferten Satelliten-Datenbank übernommen werden. Die Überschrift nennt das Datum der Datenbank.

**Suchart** (Auswahl links vom Suchfeld):

| Suchart | Durchsucht | Treffer, wenn … |
|---|---|---|
| **Program** | Programme (Sender) | der Name den Suchtext **enthält** oder die SID mit dem Suchtext **beginnt** |
| **Transponder** | Transponder | die Frequenz den Suchtext **enthält** oder der Transpondername ihn enthält |

**Bedienung**
1. In das Suchfeld klicken. Ohne Eingabe erscheint der Hinweis „Type to search…“.
2. Tippen. Eine Trefferliste erscheint, **gruppiert nach Satellit**, je Satellit höchstens **20** Einträge. Bei mehr Treffern steht „+ N more — narrow your search“. Keine Treffer: „No matches“.
   - Programm-Treffer zeigen Name (+ SID) und darunter Satellit, Frequenz, Polarisation.
   - Transponder-Treffer zeigen Frequenz, Polarisation und Transpondername.
3. Eintrag anklicken. Es werden **Frequency** und **Polarization** gesetzt; andere Felder bleiben unverändert (LOF, Switch type usw. wählt der Nutzer selbst). Eine zuvor ungültige Frequenz gilt danach wieder als gültig.
4. Das Suchfeld zeigt den gewählten Eintrag und bietet ein **Löschen-Symbol (×)**, das die Suche leert.
5. Ein Klick außerhalb schließt die Liste. Beim Wechsel der Suchart, des Tuners sowie nach Apply wird das Suchfeld geleert.

---

## 8. Apply and scan

Reihenfolge:

1. **Prüfung** der Frequenz (nicht bei *Off*, siehe 6.).
2. **Speichern** der Tunerkonfiguration. Der Eintrag in der Tunerliste (Frequenz, Status-Punkt) wird aktualisiert. Schlägt das Speichern fehl (z. B. Speicherplatz), erscheint eine Meldung und es wird nicht gescannt.
3. **Scan** (nur wenn Eingangssignal ≠ *Off*):
   - Während des Scans sind **Apply und Discard gesperrt**.
   - Ein Fortschrittsstreifen nennt die aktuellen Schritte: *Tuning to … MHz* → *Acquiring signal…* → *Reading transport stream…* → *Parsing program list…* → *Matching transponder…*.
   - Signal parameters zeigen währenddessen leere Werte, Programs „Waiting for scan…“.
4. **Ergebnis**:

   | Ergebnis | Anzeige |
   |---|---|
   | **Locked** | Signalwerte und Programmliste erscheinen, Meldung „Tuner N — Locked“, grüner Status-Punkt, Logeintrag (Standard, Frequenz, Symbolrate, Anzahl Programme) |
   | **Weak signal** | wie Locked, zusätzlich Warn-Logeintrag mit MER |
   | **No lock** (kein Signal auf der Frequenz) | Meldung „No signal at … MHz“, Signalwerte leer, Programs leer, roter Status-Punkt, Logeintrag |

5. Beim Scan eines Satelliten werden doppelte Programme (gleiche SID) entfernt. Die Seite meldet die Anzahl der übersprungenen Duplikate.
6. Bei DVB-T/T2 und DVB-C liefert der Scan Signalwerte, aber **keine Programmliste**.
7. Der Scan-Ergebnis-Stand bleibt pro Tuner erhalten und wird beim Wiederöffnen der Seite angezeigt.

**Auto-Scan nach Config-Import:** Nach dem Import einer Konfiguration werden alle aktiven (nicht *Off*) Tuner nacheinander gescannt, danach öffnet sich die Overview.

---

## 9. Discard

Stellt für den gewählten Tuner alle Felder auf den **zuletzt gespeicherten** Stand zurück, inklusive der abhängigen Felder (Switch type, SAT system, UB). Der gelbe Rahmen der Aktionsleiste verschwindet.

---

## 10. Signal parameters

Zeigt die Messwerte des letzten Scans des gewählten Tuners. Zwei Gruppen:

**Mit Balken und Farbbewertung** (grün / gelb / rot)

| Wert | Einheit |
|---|---|
| Level | dBµV |
| MER | dB |
| BER | Zahl in Exponentenschreibweise, z. B. `2.3e-7` |

Die Bewertung des Levels hängt vom Eingangssignal ab (Satellit hat andere Schwellen als Kabel/Terrestrik).

**Nur Wert**

| Wert | Einheit |
|---|---|
| Freq (tatsächlich gelockte Frequenz) | MHz |
| SR (Symbolrate) | kS/s |
| Modulation | z. B. QPSK, 8PSK, QAM-256 |
| TSID | Zahl |
| ONID | Zahl |
| TS rate | Mbps |

Zustände: **Leer** (nie gescannt oder No lock): Werte „—“; **Abgeblendet** (Tuner *Off*): „—“.

---

## 11. Programs

Liste der beim letzten Scan gefundenen Programme des Tuners mit Zähler „Programs (N)“. Je Zeile:

| Spalte | Inhalt |
|---|---|
| Program name | Name des Programms |
| Type | TV (SD/HD/UHD) oder Radio, farblich unterschieden |
| Encryption | frei (FTA) oder verschlüsselt (CA), als Symbol |

Zustände:

| Zustand | Anzeige |
|---|---|
| Scan läuft | „Waiting for scan…“ |
| nie gescannt / kein Lock / DVB-T/T2 und DVB-C | „Not scanned“ bzw. leere Liste, Zähler 0 |
| Tuner *Off* | Liste des letzten Scans, abgeblendet, mit „Last scan — tuner disabled“ |

Die Programmliste dient nur der Anzeige. Welche Programme ausgegeben werden, wird auf der Seite *Processing* gewählt (die Seite bietet dafür die Schaltfläche „Select programs“).

---

## 12. Zusammenfassung der Abhängigkeiten

```
Tuner Off/On, Input signal
├─ Off ........ Typ-Auswahl und alle Felder des letzten Typs sichtbar, gesperrt; Scan entfällt
├─ DVB-S/S2/S2X
│   ├─ immer: Frequency · Polarization · LOF · LNB voltage · ISI · PLS (Code nur wenn Mode ≠ None) · SAT-DB lookup
│   └─ Switch type
│       ├─ Legacy ............ –
│       ├─ DiSEqC ............ + SAT system (1–4)
│       ├─ Unicable 1 AXING .. + SAT system (1–2) + UB 1–8,  Frequenz = 975+(UB−1)·50, fix
│       ├─ Unicable 2 AXING .. + SAT system (1–4) + UB 1–24, Frequenz = 975+(UB−1)·50, fix
│       ├─ Unicable 2 Sky .... + SAT system (1–4) + UB 1–16, Frequenz aus Tabelle, fix
│       └─ Unicable custom ... + SAT system (1–4) + UB 1–32, Frequenz aus Inverto-Tabelle, editierbar
├─ DVB-T/T2 .... Frequency · PLP ID  (Rest automatisch)
└─ DVB-C ....... Frequency          (Rest automatisch)
```

---

## 13. Seitenaufbau (aktuelles Layout)

Die Seite besteht von oben nach unten aus: Seitenkopf, Konfigurations-Tabs, Tunerauswahl und Detailkarte, Aktionsleiste, Schritt-Navigation, Fußzeile. Der Inhalt ist auf **80 rem** Breite begrenzt und zentriert.

### 13.1 Seitenrahmen

- **Header** (5 rem hoch): Burger-Menü (öffnet die Seitenleiste), Logo, ab 1024 px die Hauptnavigation *Overview · Configuration · Maintenance*, Status-Punkt, Benutzer- und Einstellungsmenü. Er scrollt mit der Seite weg.
- **Seitenleiste:** unter 1280 px ein Overlay mit Abdunkelung, ab 1280 px eine Spalte neben dem Inhalt (ab 1600 px standardmäßig offen). Ihr Zustand wird gemerkt.
- **Seitentitel** („Input“) mit kurzer Beschreibung: „Select a tuner to configure its settings and scan its programs. Satellite inputs can use the integrated database instead of manual entry.“
- **Fußzeile:** „MIP 16-06“.

### 13.2 Konfigurations-Tabs (oben)

- Drei Kacheln: **Input** (aktiv, „Configure tuners“) · **Processing** („Select programs for output“ bzw. im MPTS-Modus „Assign programs to modulators“) · **Output** („Set stream destinations“ bzw. „Set modulator destinations“).
- Ein Klick wechselt die Seite. Unter 768 px sind die Tabs ausgeblendet.
- Die Tabs scrollen mit der Seite weg.

### 13.3 Tunerauswahl und Detailkarte (Master-Detail)

Zwei getrennte Karten (Abstand 1 rem, ab 1024 px 1,5 rem). **Ab 1024 px** stehen sie nebeneinander, **unter 1024 px** untereinander: die Tunerliste in voller Breite oben, die Detailkarte darunter.

**Links bzw. oben: Tunerliste als Tabelle**
- Ab 1024 px feste Breite ca. 30 rem, bleibt beim Scrollen stehen und scrollt intern, wenn sie höher als der Bildschirm ist. Unter 1024 px volle Breite, ohne Sticky-Verhalten.
- Titel und Tabelle haben denselben Innenabstand wie die Detailkarte (1 rem, ab 1024 px 1,5 rem), sodass beide Titel und Kartenränder bündig sind; der Titel ist so groß wie die Kartenüberschrift „Tuner N“, ohne Trennlinie darunter. Die Zeilen der Tabelle selbst bleiben dicht.
- 16 Zeilen untereinander, Spalten:

| Spalte | Inhalt |
|---|---|
| Device | Chip mit Gerätename und IP (z. B. „MIP 16-06 / 192.168.0.145“), nur Anzeige |
| Tuner | Nummer 1–16, fett |
| Freq. (MHz) | Frequenz, rechtsbündig; „—“ bei Off |
| Pol. | H / V; „—“ bei DVB-T/T2, DVB-C und Off |
| Status | Punkt: grün = Locked, gelb = Weak signal, rot = No lock, grau = Off bzw. nie gescannt |

- Die ganze Zeile ist klickbar und wählt den Tuner. Der gewählte Tuner ist hell hinterlegt, *Off*-Tuner sind abgeblendet (inkl. Device-Chip).
- Eine Auswahlliste als Ersatz für die Tunerliste gibt es nicht mehr.

**Rechts: Detailkarte**
Nimmt rechts neben der Tunerliste die restliche Breite ein, unter 1024 px die volle Breite unterhalb der Liste. Vier Bereiche untereinander, getrennt durch Linien über die volle Kartenbreite:

1. **Kopf:** Überschrift „Tuner N“, darunter nebeneinander die Buttons *Tuner Off/On* und die Auswahl *Input signal* (drei Typen).
2. **Tuner settings:** Überschrift, bei DVB-T/T2 und DVB-C der Hinweistext, darunter das Feldraster.
3. **Signal parameters und Programs:** zwei Abschnitte, immer **untereinander** (Signal parameters oben, Programs darunter), durch eine Linie getrennt.
4. **Scan-Fortschritt:** ein Streifen mit Drehsymbol und aktuellem Schritt, **nur während eines Scans** sichtbar.

### 13.4 Feldraster der Tuner settings

Die Felder stehen mit der Beschriftung **über** dem Eingabefeld.

Das Raster richtet sich nach der **Breite der Detailkarte**, nicht nach dem Fenster:

| Innenbreite der Detailkarte | Spalten |
|---|---|
| unter 30 rem | 1 |
| ab 30 rem | 2 |

Es gibt **nie drei Spalten**, weil neben der 30 rem breiten Tunerliste der Platz dafür fehlt.

Reihenfolge im Raster (nicht sichtbare Felder entfallen, die übrigen rücken nach):

1. Frequency (MHz)
2. Polarization
3. LOF Low/High (zwei Felder nebeneinander)
4. LNB voltage
5. ISI (Stream ID)
6. PLS mode / code (Auswahl und Zahl nebeneinander)
7. PLP ID
8. Switch type
9. SAT system
10. User band / frequency (Auswahl und Zahl nebeneinander)
11. SAT-DB lookup — **immer eine eigene Zeile über die volle Breite**, darin links die Suchart (feste Breite), rechts das Suchfeld mit Lupe und Löschen-Symbol; die Trefferliste öffnet sich als Dropdown direkt darunter (höchstens 18 rem hoch, scrollt intern); darunter ein Hinweistext „Selecting an entry fills Frequency and Polarization automatically.“

### 13.5 Signal parameters und Programs

- **Signal parameters:** zwei Tabellen. Links Level, MER, BER je mit Balken und Wert (Spalten: Beschriftung · Balken · Wert rechtsbündig). Rechts Freq, SR, Modulation, TSID, ONID, TS rate (Beschriftung · Wert). Sie stehen untereinander; ab **36 rem Innenbreite der Detailkarte** nebeneinander im Verhältnis 3 : 2 (Container-Breite, nicht Fensterbreite).
- **Programs:** Überschrift mit Zähler, darunter eine Tabelle mit den Spalten *Program name · Type · Encryption (Schloss-Symbol)*. Ohne Daten steht stattdessen eine kurze Textzeile (siehe 11.).

### 13.6 Aktionsleiste (unten)

- Hängt **am Seitenende** und bleibt beim Scrollen am unteren Bildschirmrand haften (0,75 rem Abstand), über dem Inhalt.
- Rechts zwei Schaltflächen: **Discard** (zurückhaltend) und **Apply and scan** (hervorgehoben). Beide bleiben immer anklickbar, während des Scans sind sie gesperrt.
- Es gibt **keinen Statustext**. Ob ungespeicherte Änderungen vorliegen, zeigt allein ein **gelber Rahmen** um die ganze Leiste; er erscheint bei der ersten Änderung und verschwindet nach Apply, Discard oder Tunerwechsel.

### 13.7 Schritt-Navigation (unter der Aktionsleiste)

- Eine Schaltfläche rechts: **Select programs →** (führt zur Seite *Processing*). Auf dem Input-Schritt gibt es keine „Zurück“-Schaltfläche.
- Erst ab 768 px sichtbar.

### 13.8 Verlassen der Seite mit ungespeicherten Änderungen

- Klick auf einen Link zu einer **anderen Seite** (Tabs, Menü, Schritt-Navigation) öffnet einen Bestätigungsdialog „Unsaved changes — Discard unsaved changes and leave this page?“ mit **Leave** / **Stay**.
- Neuladen oder Schließen des Tabs löst die Rückfrage des Browsers aus.
- Der Wechsel zwischen **Tunern** innerhalb der Seite löst diesen Dialog bisher **nicht** aus (siehe 2.).

### 13.9 Verhalten bei schmalen Bildschirmen (Zusammenfassung)

| Breite | Änderung |
|---|---|
| < 768 px | Konfigurations-Tabs und Schritt-Navigation ausgeblendet |
| < 1024 px | Tunerliste in voller Breite oben, Detailkarte darunter |
| ≥ 1024 px | Tunerliste (ca. 30 rem, sticky) links, Detailkarte rechts, Header mit Hauptnavigation, mehr Innenabstand in der Karte |
| ≥ 1280 px | Seitenleiste als feste Spalte statt Overlay |

Feldraster und Signalwerte folgen der Breite der Detailkarte (siehe 13.4 und 13.5), nicht dem Fenster. Die App ist höchstens 80 rem breit.
