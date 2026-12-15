---
title: Bekannte Grenzen und offene Schritte
version: 0.1.0
last_updated: 2026-12-15
author: Projektteam
status: review
related_docs: [../03-implementation/architecture.md, ../03-implementation/testing-strategy.md]
---

# Bekannte Grenzen

Die fachlichen Formatgrenzen sind zentral in der [README](../../README.md)
beschrieben. Sie werden hier nicht nochmals dupliziert.

| Anforderung / Thema | Stand | Quelle / naechster Schritt |
|---|---|---|
| ZIP64 mit Medien ueber 2 GiB | Automatisiert nachgewiesen | [Grossarchivtest](../../scripts/large-archive-test.ts) |
| Spalten- und Medienfilter | Automatisiert nachgewiesen | [Verarbeitungstests](../../tests/processing.test.ts) |
| Windows-Installer | Lokal erzeugt, noch unsigniert | [Paketdefinition](../../package.json) |
| GitHub Releases und Pages | Workflows vorbereitet, nicht hier veroeffentlicht | [Nutzungsanleitung](../06-tutorials/getting-started.md) |
| Codesignatur / eigenes Icon | Offen | Zertifikat beziehungsweise Grafik bereitstellen |
| Crash-Bereinigung | Normales Beenden bereinigt; harter Prozessabbruch kann Arbeitskopien hinterlassen | Eigene `import-file-cleaner-*`-Ordner im Windows-Temp-Verzeichnis manuell pruefen |
| Persistente Spaltenprofile | Nicht im ersten Scope | Spaetere Erweiterung bei Bedarf |

## Build-Abhaengigkeiten

`npm audit --omit=dev` meldete bei der initialen Pruefung keine bekannten
Laufzeitluecken. Die Build-Kette von electron-builder enthaelt dagegen
bekannte transitive Paketmeldungen, unter anderem zu tar, glob und minimatch.
Diese sind vor einer produktiven Release-Pipeline erneut zu bewerten.
Es wurden keine ungetesteten Major-Overrides oder automatischen
Downgrades des Paketierers vorgenommen.

## Weitere Prioritaeten

1. Windows-Bedienungstest mit echten Importablaeufen abschliessen.
2. CI und Pages im Zielrepository aktivieren und einen Release pruefen.
3. Codesignatur und App-Icon fuer die Verteilung bereitstellen.
4. Zusaetzliche Medienreferenzformate erst anhand konkreter Beispiele definieren.
