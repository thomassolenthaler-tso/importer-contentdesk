---
title: Changelog
version: 0.1.0
last_updated: 2026-12-15
author: Projektteam
status: review
related_docs: [../../README.md, ../03-implementation/testing-strategy.md]
---

# Changelog

## Unreleased - 2026-12-15

- `-ecommerce` in Spaltenbezeichnungen je Tabelle durch eine neue Kennung ersetzen.
- Vorschau, Spaltensuche, Mehrfachentfernung und Export verwenden dieselben neuen Namen.
- Neue Headerkonflikte und nicht darstellbare CSV-Bezeichnungen werden abgelehnt.
- Mehrere Spalten per komma- oder zeilengetrennter Namensliste abwaehlen.
- Exakter Headerabgleich mit Rueckmeldung zu Treffern und unbekannten Namen.
- Frei konfigurierbare Ersatztexte je Spalte und Arbeitsblatt ergaenzt.
- Vorschau, CSV-/Excel-Export und Medienreferenzen verwenden angewendete Ersatzwerte.
- Ersatzregeln koennen auch Zellen leeren; Ueberschriften bleiben erhalten.
- Ungueltige Regeln und in der CSV-Codierung nicht darstellbare Texte werden abgelehnt.

## 0.1.0 - 2026-12-15

- Windows-Desktop-Projekt mit Electron und TypeScript aufgebaut.
- CSV-/Excel-Spaltenauswahl, Vorschau und explizite Medienpruefung implementiert.
- ZIP64-Export mit Medienstreams, Fortschritt, Abbruch und temporaerer Ausgabe.
- Lokalen Windows-Installer sowie GitHub-Release- und Pages-Workflows vorbereitet.
- Automatisierte Verarbeitungs- und Worker-Tests ergaenzt.
- Echtes Archiv ueber 2 GiB verarbeitet; Messwerte im [Teststand](../03-implementation/testing-strategy.md).

Noch keine Aussage ueber eine produktive GitHub-Veroeffentlichung oder
Codesignierung. Grenzen siehe [Known Issues](../04-gaps/known-issues.md).
