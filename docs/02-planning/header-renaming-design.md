---
title: Ecommerce-Kennung in Spaltenbezeichnungen ersetzen
version: 1.0
last_updated: 2026-12-15
author: Projektteam
status: approved
related_docs: [import-file-cleaner-design.md, ../06-tutorials/getting-started.md]
---

# Spaltenbezeichnungen umbenennen

## Verhalten

Je Tabelle beziehungsweise Excel-Blatt kann ein Ersatz fuer die Kennung
`ecommerce` angegeben werden. Die App ersetzt jedes exakte, gross-/
kleinschreibungsabhaengige Vorkommen von `-ecommerce` im urspruenglichen
Header durch einen Bindestrich und den neuen Text.

Beispiele mit Eingabe `sgbttt`:

- `description-de_CH-ecommerce` wird `description-de_CH-sgbttt`.
- `email-ecommerce` wird `email-sgbttt`.
- `name-ecommerce-extra` wird `name-sgbttt-extra`.

Der Nutzer gibt den Text ohne fuehrenden Bindestrich ein. Fuehrende und
nachgestellte Leerzeichen werden beim Anwenden entfernt. Leere Eingaben,
fuehrender Bindestrich, Nullzeichen und Zeilenumbrueche werden mit einer
konkreten Meldung abgelehnt. Kein Regex, keine Auswertung von Ersetzungstokens.
Ohne angewendete Regel bleibt das bisherige Verhalten erhalten.

## Oberflaeche und Ruecksetzen

Der neue Bereich bietet Eingabe, Anwenden und Zuruecksetzen der Regel.
Eine Aenderung wird erst durch Anwenden uebernommen. Solange ein Entwurf
offen ist, sind Pruefung und Export gesperrt. Tabellenwechsel verwirft den
Entwurf und laedt die fuer das gewaehlte Blatt angewendete Regel.

Angewendete Regeln bleiben beim Blattwechsel erhalten. Quellenwechsel
und erneute CSV-Analyse setzen sie zurueck. Mehrfaches Anwenden arbeitet
immer auf den Originalnamen, nicht auf bereits umbenannten Namen.

Vorschau, Checkboxen, Suche, Ersatzwert-Spaltenwahl und aktive Ersatzregeln
verwenden dieselben neuen Bezeichnungen. Die Mehrfachentfernung gleicht
die angezeigten Namen ab. Spaltenindizes und Originalheader bleiben intern
unveraendert. Zellwerte, Medienpfade und Archivnamen werden nicht umbenannt.

## Validierung und Export

Die `Selection` erhaelt einen optionalen Ersatztext. Eine gemeinsame
Implementierung wird von Renderer und Worker fuer die Headerumwandlung
verwendet. CSV aendert ausschliesslich die Kopfzeile, Excel die Kopfzellen.
Datenersetzungsregeln bleiben positionsgebunden und funktionieren weiterhin.

Wenn zwei unterschiedliche Originalheader durch Umbenennung denselben
behaltenen Exportnamen erhalten, wird der Export gesperrt. Bereits im
Original gleichnamige Spalten bleiben erlaubt. Abgewaehlte Spalten verursachen
keinen Konflikt. Die Meldung nennt betroffene Namen und die Tabelle.
Die Oberflaeche zeigt Konflikte an und sperrt Pruefung sowie Speichern;
der Worker validiert unabhaengig davon.

In CSV-Codierungen nicht darstellbare neue Header werden mit einem
konkreten Fehler abgelehnt. Originale bleiben unveraendert. Nach einer
Aenderung an der angewendeten Regel ist eine neue Medienpruefung erforderlich.

## Umsetzung und Verifikation

1. Gemeinsamen Typ und reine Headerfunktionen mit Validierung ergaenzen.
2. Regel im Worker pruefen und an CSV-/Excel-Adapter weitergeben.
3. Renderer-Editor, Entwurfszustand, Namensanzeige und Konfliktpruefung verbinden.
4. Tests fuer beide Beispiele, mehrfache Vorkommen, exakte Schreibweise,
   Kollisionen, CSV-Codierung, Excel, Blattgrenzen und Zellwerterhalt ergaenzen.
5. Renderer mit simulierter Desktop-API pruefen; Build, bestehende Tests und
   Windows-Paketierung ausfuehren. Nutzungsanleitung und Changelog aktualisieren.

Nicht enthalten: beliebige Header-Suchmuster, automatische Umbenennung
aller Tabellen, persistente Profile oder Aenderungen an Medienpfaden.
