# SpeckMichs Die Stämme Tool Collection

Eine **modulare Userscript-Sammlung für Die Stämme**, die verschiedene Spielseiten gezielt erweitert und automatisiert.
Alle Funktionen sind in einzelne Module aufgeteilt und können flexibel gesteuert werden.

---

## Modulverwaltung

Unter **DS-Tools** kannst du Funktionen ein- und ausschalten. Wähle bei Bedarf einen Modus und klicke auf **Speichern**. Zusammengehörige Skripte werden automatisch gemeinsam geladen.

<img width="107" height="49" alt="DS-Tools Menü" src="https://github.com/user-attachments/assets/dfd4b477-cf70-4079-bf9c-80da94cf16b8" />

| Funktion | Auswahl |
| --- | --- |
| Befehlsplanung und Auto-Sender | Das Bestätigungsfenster enthält die Zeitwahl und den Versandschalter auf der Karte und am Versammlungsplatz. Für den Auto-Sender wählst du DS-Ultimate, TwForge oder beide Planer. Du kannst auch nur die Ankunftszeit aus DS-Ultimate übernehmen. |
| Raubzüge für ein Dorf | Wähle den Rechner für den manuellen Start oder den Rechner mit Auto-Raubzug. Massenraubzüge bleiben separat schaltbar. |
| Ressourcen-Balancer | Ein Häkchen aktiviert den Balancer und seinen Menüpunkt im Markt. |

Die Einstellungen gelten accountweit. Unter **Details** siehst du die Dateien, die zum gewählten Modus gehören.

---

## Reichweite auf der Karte

Drücke auf der **Karte** die Taste **F** oder klicke unter der Karte auf **Reichweite**. Gib oben rechts die Laufzeit für den Hinweg ein und wähle eine oder mehrere Einheiten aus. Das Startdorf ist dein aktuell ausgewähltes Dorf.

Die farbigen Linien folgen den Feldgrenzen. Alle Felder innerhalb einer Linie sind in der eingestellten Zeit erreichbar. Einheiten mit gleicher Geschwindigkeit teilen sich eine Farbe. Mit **F** oder **×** schließt du die Anzeige.

---

## Bot-Schutz

Sobald DS-Tools einen Bot-Schutz erkennt, stoppt es die Automatik in den geöffneten Spiel- und Planer-Tabs. Das gilt auch für Hinweise im Questlog. Eine gewöhnliche „Neu“-Quest löst keinen Stopp aus.

Schließe die Prüfung selbst ab. **Lade danach jeden Tab neu, in dem DS-Tools wieder laufen soll.** Das Schließen des Hinweises startet keine Automatik. Ausstehende Klicks und Timer werden verworfen. Bereits an das Spiel übermittelte Befehle kann DS-Tools nicht zurückholen.

Aktiviere unter **DS-Tools** die Option **Discord bei Angriffen und Bot-Schutz benachrichtigen** und speichere deine Webhook-URL. Der Tab mit dem Bot-Schutz sendet die Warnung sofort und einmal pro Seite, auch wenn die Prüfung schon beim Laden erscheint. Die übrigen Tabs stoppen ohne zusätzliche Meldung. Bei ausgeschaltetem Modul oder fehlender URL stoppt DS-Tools ebenfalls.

---

## Benachrichtigungen

Das Projekt unterstützt **Discord-Webhooks**, z. B. zum Senden von Benachrichtigungen bei bestimmten Spielereignissen (Inc-Reminder etc.).
Die Konfiguration erfolgt ebenfalls über die DS-Tools-Einstellungsseite.

---

## Installation

Direkter Installations-Link für Tampermonkey / Violentmonkey:

```
https://raw.githubusercontent.com/EmoteBot6/DieStaemmeScripts/master/main.user.js
```

Nach der Installation erscheint im Spielmenü der Eintrag **DS-Tools**.

---

## Development Setup

Beiträge sind ausdrücklich erwünscht.

### Schritte

1. Repository klonen
2. Neuen Branch erstellen
3. Lokalen HTTP-Server starten, z. B. mit Python:

```bash
python3 -m http.server 8123
```

4. Im Tampermonkey-Menü das Environment auf **dev** umstellen:

<img width="428" height="89" alt="Tampermonkey Dev Environment" src="https://github.com/user-attachments/assets/ec8b8ee0-e8a0-4d5f-9250-d90712479b3f" />

Danach werden die Module aus dem lokalen Manifest geladen.

### Tests vor dem Refactoring

Für die Tests empfehlen wir Node.js 22 oder 24 mit npm. Im Projektordner laufen alle Prüfungen mit diesen Befehlen.

```bash
npm ci --ignore-scripts
npx playwright install --only-shell chromium
npm run test:all
```

Für schnelle Durchläufe reicht `npm test`. Mit `npm run test:browser` prüfst du die Oberfläche in Chromium. Die Tests verwenden lokale Beispieldaten und brauchen weder einen Spielaccount noch einen Webhook.

Der [Tests-Workflow](.github/workflows/tests.yml) läuft bei Pushes und Pull Requests. [Die Testanleitung](tests/README.md) beschreibt die abgedeckten Abläufe, bekannte Probleme und die Fehlersuche.

---

## Mitmachen

Pull Requests und Issues jeder Art sind willkommen.
Der Code ist bewusst modular aufgebaut, um Erweiterungen einfach zu halten.
