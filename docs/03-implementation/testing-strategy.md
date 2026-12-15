---
title: Tests und Verifikationsstand
version: 0.1.0
last_updated: 2026-12-15
author: Projektteam
status: review
related_docs: [architecture.md, ../04-gaps/known-issues.md]
---

# Tests

## Automatisierte Befehle

| Befehl | Prueft |
|---|---|
| `npm test` | CSV, Excel, Medienreferenzen, Originalschutz bei Quelldateiaenderung und PIM-Beispiel |
| `npm run build` | Strikte TypeScript-Pruefung und Desktop-/Worker-/Renderer-Build |
| `npm run test:large` | Echte ZIP-Ein- und Ausgabe ueber 2 GiB, SHA-256 und ZIP64, RAM unter 512 MiB |
| `npm run package:win` | Windows-x64-NSIS-Installer |

Die [fokussierten Verarbeitungstests](../../tests/processing.test.ts) enthalten
23 Faelle. Ein [Worker-Integrationstest](../../tests/worker.test.ts) prueft
zusaetzlich die gebaute CommonJS-Datei mit echten Worker-Nachrichten.
Der lokale PIM-Test wird in CI explizit uebersprungen, wenn die nicht
versionierte Beispieldatei fehlt. Es wird keine prozentuale Testabdeckung
behauptet; es existiert keine Coverage-Messung.

## Gemessener Grossarchivtest am 2026-12-15

Quelle: [large-archive-test.ts](../../scripts/large-archive-test.ts).

| Messwert | Ergebnis |
|---|---|
| Eingabearchiv | 2.165.309.852 Bytes |
| Ausgabearchiv | 2.165.309.853 Bytes |
| Medieninhalt | 2.165.309.440 Bytes |
| Spitzen-RSS des Testprozesses | 127,9 MiB |
| Laufzeit inklusive Erzeugung und Pruefung | 21,0 Sekunden |
| SHA-256 des Medieninhalts | Identisch |
| ZIP64-Endeintrag | Vorhanden |

Der Test erzeugt und entfernt ca. 4,1 GiB temporaere Dateien. Dies ist ein
konkreter Nachweis fuer diese Testdaten, keine allgemeine Laufzeit- oder
Speichergarantie fuer beliebige Excel-Dateien oder Millionen Archiveintraege.

## Desktop und CI

Ein erfolgreicher Verarbeitungs- oder Paketierungstest ersetzt keinen
Bedienungstest. App-Start, native Dateidialoge, Spaltenwahl, Export und
Abbruch sind gesondert ueber die Desktop-Oberflaeche zu pruefen.

Die paketierte App wurde lokal gestartet. Eine geoeffnete PIM-Datei,
Spaltensuche, abgewaehlte Spalte und aktualisierte Vorschau wurden in der
laufenden Oberflaeche beobachtet. Die Bedienung wurde vom Nutzer uebernommen;
ein vollstaendiger automatisierter Desktop-Export und ein Installer-
Installationslauf sind damit nicht nachgewiesen.

Die GitHub-Workflows sind vorbereitet; ihre Ausfuehrung in GitHub wurde in
dieser Sitzung noch nicht nachgewiesen.

## Erweiterung: Spaltenwerte ersetzen

Zusaetzliche Verarbeitungstests pruefen feste Ersatztexte fuer alle Datenzeilen,
leere Zellen, CSV-Quoting, Excel-Textwerte, Blattgrenzen, Medienreferenzen nach
Ersetzung sowie ungueltige Regeln und nicht darstellbare Zeichen.
Der gebaute Worker uebertraegt die Ersatzregeln ueber seine Nachrichtenschnittstelle.

Der Renderer wurde im integrierten Browser mit einer simulierten Desktop-API
geprueft: angewendete Vorschau, Nachrichteninhalt, Sperre bei Entwurfswerten,
Invalidierung des Exportergebnisses, Blattwechsel, Leeren und Entfernen.
Dies ersetzt keinen erneuten nativen Desktop-Installationslauf.

## Erweiterung: Spaltenliste

Zwei reine Tests pruefen Listenzerlegung, doppelte Eingaben und Header,
exakten Namensabgleich und unbekannte Namen. Ein Integrationstest entfernt
die 36 Namen aus der Beispielanforderung aus CSV und Excel im selben ZIP
und verifiziert die verbleibenden Werte.

Der Renderer wurde im integrierten Browser mit simulierter Desktop-API
geprueft: Ausfuehren trotz aktiver Spaltensuche, Treffer- und Fehleranzeige,
vorherige manuelle Abwahl, idempotente Wiederholung, Nachrichteninhalt,
unveraenderte zweite Tabelle, inaktive Ersatzregeln, Reset beim Blattwechsel,
Exportinvalidierung, leere Eingabe und Exportsperre ohne verbleibende Spalten.

## Erweiterung: Spaltenbezeichnungen umbenennen

Vier weitere Tests pruefen die beiden Beispielnamen, mehrfache Vorkommen,
woertliche Ersetzung, Gross-/Kleinschreibung, neue Headerkonflikte, ungueltige
Regeln und CSV-Codierungsgrenzen. Ein CSV-/Excel-ZIP-Test verifiziert
umbenannte Kopfzeilen bei unveraenderten Daten, Medienpfaden und Originalen.
Die Regeln bleiben blattbezogen; Wechseln und Entfernen der Regel wird
ebenfalls geprueft. Der gebaute Worker prueft Umbenennung und Datenersetzung
gemeinsam ueber die Nachrichtenschnittstelle.

Der Renderer wurde im integrierten Browser mit simulierter Desktop-API
geprueft: konsistente neue Bezeichnungen, unveraenderte Datenvorschau,
Spaltensuche, Mehrfachentfernung anhand neuer Namen, Konfliktsperre und
deren Aufloesung durch Abwaehlen, Blattgrenzen, Zuruecksetzen,
nicht kumulative Anwendung und Invalidierung der Exportfreigabe.
Kein erneuter nativer Installationslauf ist damit nachgewiesen.
