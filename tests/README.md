# Tests für die Die Stämme Tool Collection

Die Tests laden die Skripte und Manifeste direkt aus dem aktuellen Projektordner. Du kannst sie vor und nach jedem Refactoring ausführen. Dafür brauchst du keine Git-Historie, keine Browsererweiterung und keinen lokalen Webserver.

## Lokal starten

Nutze Node.js 22 oder 24 mit npm. Führe die Befehle im Hauptverzeichnis des Projekts aus.

```bash
npm ci --ignore-scripts
npx playwright install --only-shell chromium
npm run test:all
```

Unter Linux kann Playwright mit `npx playwright install --with-deps --only-shell chromium` auch die benötigten Systembibliotheken installieren. Unter Windows kannst du `npm.cmd` und `npx.cmd` verwenden, falls PowerShell die Skripte blockiert.

| Aufgabe | Befehl |
| --- | --- |
| Alle Node-Tests ohne Browser | `npm test` |
| Raubzug-Timer gezielt prüfen | `node --test tests/unit/scavenge-auto.test.js` |
| Alle Browser-Tests | `npm run test:browser` |
| Nur die schwebenden Bedienelemente | `npm run test:browser -- panels.spec.js` |
| Kompletten Durchlauf starten | `npm run test:all` |

Für lokal installiertes Chrome kannst du vor dem Browser-Test die Umgebungsvariable `PLAYWRIGHT_CHANNEL` auf `chrome` setzen.

## Was wird geprüft?

| Bereich | Beispiele |
| --- | --- |
| Loader und Manifeste | Pfade inklusive Großschreibung, Dev-/Prod-Abgleich, Routen, Modul-IDs, gespeicherte Einstellungen, Wiederholungen nach Ladefehlern |
| Zusammenspiel | Gleichzeitiger Start der Versammlungsplatz-Module, pausierte Timer, Tabwechsel, Schutzmeldung während eines Downloads |
| Raubzüge | Verteilung pro Modus, Mindestbevölkerung, laufende und gesperrte Slots, Einheitenlimits, Reihenfolge und Abstände der Klicks, Reload |
| Planer und Befehle | Übergabe von Uhrzeit und Einheiten, Zuordnung von Dörfern, Serverzeit, Abbruch, manuelle Bestätigung, Schließen des richtigen Tabs |
| Weitere Abläufe | Rekrutierung, Farm-Assistent, Baba Farmer, Bauvorlagen, Marktsummen, Ressourcenausgleich, Massenunterstützungsfilter, Kartenlaufzeiten, Incomings, Stammesstatistik, Benachrichtigungen |
| Chromium | Gleiche Breite und freie Sicht auf die Schalter bei allen sechs Ladereihenfolgen, schmale Fenster, Klicks, Speichern und Neuladen |

Die Tests mit jsdom verwenden eine virtuelle Uhr und simulieren die Schnittstellen von Spiel und Userscript-Manager. Die Browser-Tests laden die echte Oberfläche des Userscripts in Chromium auf lokal erzeugten Seiten. Externe Anfragen werden abgefangen. Änderungen am echten Spiel-HTML, am Userscript-Manager und an der Auslieferung durch GitHub oder ein CDN können trotzdem eine manuelle Prüfung erfordern.

## Bekannter Fehler vor dem Refactoring

Der Test für das Tastenkürzel **S** auf `screen=place&mode=call` läuft als `test.todo` in [integration.test.js](unit/integration.test.js). Der Loader lädt `modules/massSupporter.js`, aber die Datei definiert eine Funktion, ohne sie aufzurufen. Dadurch wird der Tastatur-Listener nicht registriert. Der Test meldet das Problem, ohne den restlichen Durchlauf zu blockieren. Entferne beim Beheben des Fehlers das `.todo` und prüfe das Öffnen des Fensters mit vorhandenen und mit leeren Einstellungen.

Das Ausschalten von Auto Raubzug verhindert neue Planungen. Eine bereits gestartete Klickfolge läuft im aktuellen Stand noch zu Ende. Beim Massenraubzug stoppt der nächste Schritt. Die Tests prüfen diese Abläufe getrennt.

## Änderungen absichern

1. Starte vor dem Umbau `npm run test:all` und prüfe die Ausgangslage.
2. Ergänze für den betroffenen Ablauf einen Test mit den bisherigen Eingaben und beobachtbaren Ergebnissen. In `tests/helpers/` liegen die gemeinsame Testumgebung und die Beispieldaten.
3. Ändere das Modul und führe zuerst den passenden Einzeltest aus. Passe Erwartungswerte nur an, wenn sich das gewünschte Verhalten bewusst ändert.
4. Prüfe vor dem Merge den vollständigen Durchlauf. Bei neuen Modulen helfen die Routentests in `tests/unit/loader.test.js`. Ergänze für neue Bedienelemente einen Browser-Test unter `tests/browser/`.

## GitHub Actions

Der [Workflow](../.github/workflows/tests.yml) startet bei jedem Push, bei Pull Requests und manuell über **Actions → Tests → Run workflow**. Die Node-Tests laufen unter Linux mit Node.js 22 und 24 sowie unter Windows mit Node.js 22. Ein eigener Linux-Job führt die Chromium-Tests aus.

Bei Browserfehlern enthält das Artefakt `playwright-failures` sieben Tage lang Screenshots und Traces. Lokal findest du sie in `test-results/`. Eine entpackte Trace-Datei lässt sich mit `npx playwright show-trace pfad/zur/trace.zip` untersuchen. Für verbindliche Prüfungen vor dem Merge müssen die Jobs in den GitHub-Branch-Regeln als erforderlich ausgewählt sein.
