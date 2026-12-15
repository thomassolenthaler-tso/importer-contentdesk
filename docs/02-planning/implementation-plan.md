---
title: Import File Cleaner - Umsetzungsplan
version: 1.0
last_updated: 2026-12-15
author: Projektteam
status: approved
related_docs: [import-file-cleaner-design.md]
---

# Umsetzungsplan

Grundlage ist der [freigegebene Entwurf](import-file-cleaner-design.md).

1. Electron-/TypeScript-Projekt mit getrenntem Hauptprozess, Preload,
   Oberflaeche und Verarbeitungs-Worker aufbauen.
2. ZIP64-faehige Archivstreams, sichere Pfadpruefung, CSV-Filterung,
   Excel-Datenadapter und explizite Medienreferenzen implementieren.
3. Analyse, Vorschau, Spaltenauswahl, Referenzpruefung und Export mit
   Fortschritt, Fehleranzeige und Abbruch verbinden.
4. Windows-Installer, GitHub-Release-Workflow und statische Download-Seite
   vorbereiten. Keine automatische Veroeffentlichung aus dieser Sitzung.
5. Typpruefung, Build, fokussierte Tests und vorhandene ZIP-Beispiele pruefen.
   ZIP64 und begrenzten Speicherverbrauch zusaetzlich mit einem echten
   Archiv ueber 2 GB messen. Desktop-Oberflaeche separat starten und pruefen.

## Technische Festlegungen

- ZIP-Streams: yauzl zum Lesen, yazl zum Schreiben.
- CSV: csv-parse/csv-stringify und iconv-lite.
- Excel: SheetJS-kompatibles Paket `@e965/xlsx`; nur Datenwerte exportieren.
- Einzelne Excel-Dateien auf 128 MiB begrenzen und dies vor der Analyse melden.
- CSV: UTF-8, UTF-8 mit BOM, UTF-16LE mit BOM und Windows-1252.
  Bei unsicherer Erkennung manuelle Auswahl verlangen.
- Ein Auftrag arbeitet mit genau einer Quelldatei; ZIPs koennen viele
  Tabellen enthalten. Neue Quelle ersetzt den bisherigen Auftrag.
- Referenzierte Medien vor dem Schreiben analysieren. Probleme erfordern
  explizite Bestaetigung, fehlende Dateien werden nicht erfunden.
- Arbeitsdateien unter einem eigenen temporaeren Sitzungsordner halten.
  Ausgabe zunaechst neben dem Ziel schreiben; Original niemals ueberschreiben.
- Tests erzeugen eigene temporaere Daten und entfernen nur diese.

## Abhaengigkeiten und Risiken

Einzelne grosse Excel-Arbeitsmappen bleiben speicherintensiv und sind bewusst
begrenzt. Windows-Codesignierung benoetigt ein separates Zertifikat.
GitHub Pages und Releases benoetigen ein vom Nutzer bereitgestelltes
Repository. Zu Planungsbeginn gab es noch kein Git-Repository; dieses wurde
zwischenzeitlich eingerichtet. Eine Veroeffentlichung wird nicht impliziert.
