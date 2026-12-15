---
title: Mehrere Spalten per Textliste entfernen
version: 1.0
last_updated: 2026-12-15
author: Projektteam
status: approved
related_docs: [import-file-cleaner-design.md, ../06-tutorials/getting-started.md]
---

# Mehrere Spalten per Textliste entfernen

## Verhalten

Ein Textfeld nimmt Spaltennamen entgegen, getrennt durch Kommas oder
Zeilenumbrueche. Fuehrende und nachgestellte Leerzeichen der Eingaben
werden entfernt. Leere Eintraege und wiederholte Namen werden ignoriert.
Eintraege sind woertliche Spaltennamen, keine Regex oder Wildcards.
Spaltennamen mit eingebetteten Kommas oder Zeilenumbruechen werden weiterhin
ueber ihre Checkboxen bedient; das Textfeld ist kein CSV-Parser.

**Spalten abwaehlen** entfernt alle exakt passenden Spaltenpositionen aus
der Auswahl der aktuell gewaehlten Tabelle beziehungsweise des aktuellen
Excel-Blatts. Gross-/Kleinschreibung und der gespeicherte Spaltenname sind
massgeblich. Alle gleichnamigen Spalten werden getroffen. Andere Auswahlwerte
und Ersatzregeln bleiben unveraendert. Die Spaltensuche schraenkt den Vorgang
nicht ein.

Es gibt keine automatische Vorauswahl oder fest eingebauten Beispieldaten.
Das Bearbeiten des Textfelds allein aendert keine Checkbox und keinen Export.
Beim Tabellenwechsel, Quellenwechsel und bei erneuter Analyse werden Eingabe
und Rueckmeldung zurueckgesetzt.

## Rueckmeldung und Export

Die Rueckmeldung nennt gefundene Spaltenpositionen, neu abgewaehlte Spalten
und nicht gefundene Namen. Bei leerer Liste wird eine konkrete Meldung
angezeigt und nichts geaendert. Nicht gefundene Namen verhindern die
Verarbeitung der Treffer nicht.

Bei einer tatsaechlichen Auswahlveraenderung werden Pruefergebnis und
Exportfreigabe verworfen. Vorschau, Checkboxen, Zaehler und inaktive
Ersatzregeln werden aktualisiert. Ist keine Spalte mehr ausgewaehlt,
blockiert die bestehende Validierung den Export.

Originaldateien bleiben unveraendert. Manuelle Checkboxen und **Alle
auswaehlen** erlauben eine Korrektur vor dem Export. Die bestehende
CSV-/Excel-Filterung und Medienpruefung bleiben die einzige Exportlogik.

## Umsetzung und Tests

1. Kleine reine Funktion fuer Listenzerlegung und exakten Headerabgleich
   im Renderer ergaenzen; Treffer als Spaltenindizes liefern.
2. Textfeld, Aktion und barrierearme Rueckmeldung im bestehenden
   Spaltenbereich integrieren.
3. Bestehende Invalidierung und Darstellung wiederverwenden.
4. Fokussierte Tests fuer Trennzeichen, Leerzeichen, doppelte Eingaben und
   Header, Gross-/Kleinschreibung, Teilnamen und unbekannte Namen ergaenzen.
5. Renderer mit simulierter Desktop-API pruefen: Auswahl, Vorschau,
   Nachrichteninhalt, Blattgrenzen und Exportinvalidierung.
6. Nutzungsanleitung und Changelog aktualisieren; Tests, Typpruefung und
   Windows-Paketierung ausfuehren.

Keine neue Worker-Schnittstelle, persistente Profile, Mustererkennung oder
automatische Anwendung auf andere Tabellen in dieser Erweiterung.
