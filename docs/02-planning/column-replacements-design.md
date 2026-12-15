---
title: Feste Ersatzwerte je Spalte
version: 1.0
last_updated: 2026-12-15
author: Projektteam
status: approved
related_docs: [import-file-cleaner-design.md, ../06-tutorials/getting-started.md]
---

# Feste Ersatzwerte je Spalte

## Freigegebener Umfang

Je Tabelle beziehungsweise Excel-Arbeitsblatt koennen mehrere Spalten eigene
feste Ersatztexte erhalten. Jede Regel ersetzt alle Datenzellen ihrer Spalte,
auch leere Zellen. Ueberschriften bleiben unveraendert. Ersatztexte sind
woertliche Zeichenketten, keine Formeln oder Listen. Ein leerer Ersatztext
leert die Zellen; das Entfernen der Regel stellt die Originalwerte wieder her.

Beispiel: In der Spalte `categories` wird jeder Datenwert durch exakt
`sgbttt,sgbttt_aktivitaeten_erlebnisse` ersetzt. Das Komma gehoert zum Zellwert.
Es gibt keine automatisch aktive Sonderregel fuer diese Spalte.

## Bedienung

Im Bereich der Spaltenauswahl erhaelt jede Tabelle einen Editor fuer
Spalte, Ersatztext, Anwenden und Entfernen der Regel. Aktive Regeln werden
angezeigt. Der Editor kann auch Spalten ausserhalb der Vorschaugrenze waehlen.
Die Vorschau verwendet die angewendeten Regeln.

Eine Aenderung macht ein vorheriges Pruefergebnis ungueltig. Ein noch nicht
angewendeter Entwurf wird nicht exportiert und als solcher gekennzeichnet.
Beim Tabellenwechsel werden angewendete Regeln beibehalten, der Entwurf
verworfen. Quellenwechsel oder erneute CSV-Analyse setzt Regeln zurueck.

## Datenfluss und Validierung

Die bestehende `Selection` erhaelt optionale Regeln aus Spaltenindex und
Ersatztext. Der Worker validiert Typen, eindeutige Indizes und vorhandene
Spalten. Doppelte Ueberschriften sind durch Positionszuordnung eindeutig.

CSV und Excel wenden dieselben Regeln auf behaltene Datenzellen an.
Abgewaehlte Spalten werden entfernt; ihre Regeln wirken nicht.
Medienreferenzen werden erst nach dem Ersetzen gesammelt. Ersetzte
Excel-Formel- oder Fehlerzellen werden nicht mehr anhand des alten Inhalts
abgelehnt. Nicht ersetzte Zellen behalten die bisherigen Pruefungen.

CSV behaelt Streaming, Trennzeichen und Codierung bei. Nicht in der
Zielcodierung darstellbare Ersatztexte werden mit konkretem Fehler abgelehnt,
nicht still durch Fragezeichen ersetzt. Excel speichert Ersatzwerte als Text.
Originale bleiben unveraendert.

## Verifikation und Umsetzung

1. Nachrichtentypen und zentrale Regelauswertung ergaenzen.
2. Regeln im Auftrag validieren und an CSV-/Excel-Adapter weiterreichen.
3. Editor, Vorschau, Invalidierung und Reset in die Oberflaeche integrieren.
4. Nutzungsanleitung und Changelog aktualisieren.
5. Fokussierte Tests fuer CSV-Quoting, leere Werte, Excel-Textwerte,
   Medienreferenzen und ungueltige Regeln ausfuehren; Build pruefen.

Eine allgemeine Suchen/Ersetzen-Engine, Bedingungen, Regex und persistente
Profile gehoeren nicht zu dieser Erweiterung.
