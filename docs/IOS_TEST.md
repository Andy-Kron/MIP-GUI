# Test am iPhone im eigenen Netz

## Server

```powershell
python -m http.server 8000 --directory "C:\Users\AK\OneDrive\Coding\MIP_v5"
```

- iPhone im selben WLAN: `http://<IPv4 des PCs>:8000/index.html` (IP per `ipconfig`).
  `http://` und `:8000` mit eintippen.
- Der Vorschau-Server von Claude ist auf `127.0.0.1` gebunden und vom iPhone nicht erreichbar.
- Die Windows-Firewall muss Python im privaten Netz eingehend erlauben.
- Jeder Aufruf steht im Terminal mit der IP des Absenders. Keine Zeile vom iPhone =
  die Anfrage kommt nicht an (Adresse, Gast-WLAN, VPN, Router).
- Der Server gibt den ganzen Projektordner im Netz frei: nur im Heimnetz, danach `Strg+C`.
- `localStorage` gilt je Adresse: Unter der neuen Adresse Tuner auf „Input“ scannen oder
  eine Konfiguration importieren.
- Ein Upload von `dist/` auf den Webserver ist zum Testen nicht nötig.

## Verhalten nur am Gerät

Scroll-Fehler von iOS Safari lassen sich am PC nicht verlässlich nachstellen (S46 in
[FALLEN.md](FALLEN.md)). Dann am Gerät messen: eine vorübergehende, fest positionierte
Anzeige (`pointer-events: none`) als eigene Skriptdatei, die bei `pointerdown`, `click`
(sofort, nächster Frame, 500 ms) und `scroll` protokolliert:

- `scrollY`, `documentElement.scrollHeight`, `visualViewport.height`
- einen Ladezähler aus `sessionStorage` (unterscheidet Neuladen von Scrollen)

Screenshot vom iPhone auswerten, Datei und Skriptzeile danach wieder entfernen.
