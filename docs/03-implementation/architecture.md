---
title: Architektur und Tech Stack
version: 0.1.0
last_updated: 2026-12-15
author: Projektteam
status: review
related_docs: [../02-planning/import-file-cleaner-design.md, testing-strategy.md, ../06-tutorials/getting-started.md]
---

# Implementierte Architektur

## Tech Stack

Die verbindlichen Versionen stehen im [Lockfile](../../package-lock.json).
Direkte Abhaengigkeiten und Paketierung stehen in der
[Paketdefinition](../../package.json): Electron 45.7.0, TypeScript 5.9,
esbuild 0.28, yauzl 3.4, yazl 3.3, csv-parse 7,
csv-stringify 6, iconv-lite 0.7 und @e965/xlsx 0.20.3.

Entwicklung und Tests verwenden Node.js 24. Die App bringt ihre eigene
Electron-Laufzeit mit; Endnutzer brauchen kein installiertes Node.js.

## Komponenten

| Datei | Verantwortung |
|---|---|
| [main/index.ts](../../src/main/index.ts) | Fenster, Dateidialoge, Auftragsverwaltung, Worker, Abbruch, Originalschutz |
| [preload/index.ts](../../src/preload/index.ts) | Eng begrenzte typisierte IPC-API |
| [renderer/index.ts](../../src/renderer/index.ts) | Spaltenwahl, begrenzte Vorschau, CSV-Einstellungen, Referenzbestaetigung |
| [shared/contracts.ts](../../src/shared/contracts.ts) | Gemeinsame Auftrags- und Ergebnistypen |
| [shared/header-renaming.ts](../../src/shared/header-renaming.ts) | Gemeinsame Headerumbenennung, Eingabe- und Konfliktpruefung |
| [processing/worker.ts](../../src/processing/worker.ts) | Isolierte Ausfuehrung und Fortschrittsmeldungen |
| [processing/jobs.ts](../../src/processing/jobs.ts) | Analyse, Arbeitskopien, Filterauftraege, Referenzinventar |
| [processing/tables.ts](../../src/processing/tables.ts) | CSV-Streams und Excel-Datenadapter |
| [processing/archive.ts](../../src/processing/archive.ts) | ZIP64, Pfadpruefung, CRC-Pruefung und Medienstreams |

## Datenfluss

```mermaid
flowchart TD
    A[Datei oeffnen] --> B[Eigener temporaerer Sitzungsordner]
    B --> C[Tabellen lokal bereitstellen]
    C --> D[Spalten und begrenzte Vorschau]
    D --> E[Spaltenauswahl bestaetigen]
    E --> F[Gefilterte Tabellen schreiben und Referenzen sammeln]
    F --> P[Referenzierte Medien streamen und CRC pruefen]
    P --> G[Probleme anzeigen und gegebenenfalls bestaetigen]
    G --> H[ZIP64 in temporaere Zieldatei streamen]
    H --> I[Nach Abschluss auf Zielnamen umbenennen]
```

Medien werden nicht in den Sitzungsordner entpackt. Referenzierte Medien
werden bei der Vorbereitung und erneut beim Export nacheinander gelesen
und mit CRC geprueft. Bekannte beschaedigte Eintraege werden gemeldet;
ihre Zellreferenzen werden aus den gefilterten Tabellen entfernt. Weitere
Einzelheiten stehen in der [Nutzungsanleitung](../06-tutorials/getting-started.md#beschaedigte-medien-im-zip).
Gefilterte Tabellen liegen temporaer auf Platte. Groessere Archive
erfordern deshalb freien Platz fuer Arbeitskopien und Ergebnis.

## Isolation und Fehlerbehandlung

Die Oberflaeche hat keinen Node.js-Zugriff. Context Isolation, Sandbox und
Content Security Policy sind aktiv. IPC akzeptiert nur das eigene Hauptfenster.
Es gibt keinen Webserver und keine eingehenden Netzwerk-Schnittstellen.

Worker melden Fehler statt Erfolgsersatzwerten. Ein Abbruch beendet den
Worker; der Hauptprozess entfernt die eigene unfertige Ausgabe.
Ein eigener temporaerer Sitzungsordner wird beim Quellenwechsel und
normalen App-Ende entfernt. Nach einem Prozessabsturz koennen Reste
zurueckbleiben; siehe [Known Issues](../04-gaps/known-issues.md).

## Verteilung

Die [Windows-Pipeline](../../.github/workflows/windows.yml) erstellt Installer
und veroeffentlicht sie nur bei einem gepushten Versionstag als GitHub Release.
Manuelle Workflow-Laeufe erzeugen lediglich ein herunterladbares Build-Artefakt.
Die [Pages-Pipeline](../../.github/workflows/pages.yml) verteilt ausschliesslich
die statische [Download-Seite](../../site/index.html).
