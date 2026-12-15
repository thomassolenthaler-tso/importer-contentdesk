---
title: Import File Cleaner
version: 0.1.0
last_updated: 2026-12-15
author: Projektteam
status: review
related_docs: [docs/02-planning/import-file-cleaner-design.md, docs/03-implementation/architecture.md, docs/06-tutorials/getting-started.md]
---

# Import File Cleaner

Lokale **Windows-x64-Desktop-App** zum Bereinigen von Importarchiven.
Keine Cloud-Verarbeitung und kein Backend.

- ZIP, CSV, XLSX und XLS oeffnen.
- Pro Tabelle oder Arbeitsblatt Spalten suchen und auswaehlen.
- Mehrere Spalten durch Einfuegen einer Namensliste auf einmal entfernen.
- `-ecommerce` in Spaltenbezeichnungen durch eine eigene Kennung ersetzen.
- Alle Datenwerte einzelner Spalten durch frei waehlbaren Text ersetzen.
- Vorschau und explizite Pruefung der Medienreferenzen.
- Nur referenzierte Medien behalten; Originaldateien bleiben unveraendert.
- Neues ZIP ueber einen Speichern-Dialog erstellen.
- ZIP64 und Streaming fuer Archive ueber 2 GB.

## Start fuer Entwicklung

Node.js 24 LTS und npm verwenden:

```powershell
npm ci
npm start
```

```powershell
npm test
npm run build
npm run test:large
npm run package:win
```

`test:large` erzeugt und entfernt eigene Testdateien mit ca. 4,1 GiB
Platzbedarf. Der Windows-Installer entsteht unter `release`.
Es wird nichts automatisch hochgeladen oder veroeffentlicht.

## Grenzen der ersten Version

- Ein Auftrag arbeitet mit einer Quelldatei; ein ZIP darf viele Tabellen enthalten.
- Medienreferenzen muessen vollstaendige relative Archivpfade als Zellwert sein.
  Keine automatische Aufloesung von HTML, Referenzlisten oder externen URLs.
- Nicht referenzierte Nicht-Tabellendateien werden entfernt.
- Excel: maximal 128 MiB je Datei und 2 Millionen Zellen je Arbeitsblatt.
  Ausgabe immer XLSX; Datenwerte statt aktiver Formeln. Formatierungen,
  Diagramme und Makros werden nicht garantiert erhalten.
- CSV: UTF-8, UTF-8 mit BOM, Windows-1252 und UTF-16LE mit BOM.
  Unsichere Erkennung muss bestaetigt werden. Maximal 16 MiB je CSV-Datensatz.
- Keine verschluesselten Archive, keine rekursive Verarbeitung verschachtelter ZIPs.
- Installer noch ohne Codesignatur und eigenes App-Icon.

## Dokumentation

- [Dokumentationsindex](docs/README.md)
- [Freigegebener Entwurf](docs/02-planning/import-file-cleaner-design.md)
- [Umsetzungsplan](docs/02-planning/implementation-plan.md)
- [Architektur und Datenfluss](docs/03-implementation/architecture.md)
- [Einrichtung, Nutzung und Veroeffentlichung](docs/06-tutorials/getting-started.md)
- [Teststand](docs/03-implementation/testing-strategy.md)
- [Bekannte Grenzen und technische Schulden](docs/04-gaps/known-issues.md)
