---
title: Einrichtung, Nutzung und Veroeffentlichung
version: 0.1.0
last_updated: 2026-12-15
author: Projektteam
status: review
related_docs: [../../README.md, ../03-implementation/architecture.md, ../04-gaps/known-issues.md]
---

# Einrichtung

## Lokal entwickeln und paketieren

Unter Windows x64 Node.js 24 LTS installieren. Im Projektordner:

```powershell
npm ci
npm start
```

`npm start` baut die App und startet Electron. Kein Browser-Backend noetig.
Falls npm blockierte Installationsskripte meldet, nicht pauschal alle Skripte
freigeben; die betroffenen Pakete und die lokale npm-Richtlinie pruefen.

```powershell
npm run package:win
```

Der Installer liegt danach unter
`release\Import-File-Cleaner-0.1.0-Setup.exe`.
Alternativ startet `release\win-unpacked\Import File Cleaner.exe` ohne
Installation. Der Ordner `win-unpacked` muss dabei vollstaendig bleiben.
Windows-Warnungen zu unbekannten Herausgebern nicht blind uebergehen.

## Importdatei bereinigen

1. **Datei oeffnen** und ZIP, CSV oder Excel auswaehlen.
2. Je Tabelle beziehungsweise Arbeitsblatt Spalten waehlen.
3. Bei unsicherer CSV-Erkennung Codierung und Trennzeichen bestaetigen.
   Eine erneute Analyse setzt die Spaltenauswahl zurueck.
4. **Auswahl & Medien pruefen** ausfuehren.
5. Fehlende, mehrdeutige und beschaedigte Medien pruefen. Nur mit
   ausdruecklicher Bestaetigung ohne diese Medien fortfahren.
6. **Neues ZIP speichern** und einen vom Original verschiedenen Zielpfad waehlen.

Die Vorschau zeigt hoechstens 50 ausgewaehlte Spalten, zehn Datenzeilen und
500 Zeichen je Zelle. Die eigentliche Filterung verarbeitet alle ausgewaehlten
Spalten und alle Zeilen.

### Beschaedigte Medien im ZIP

Die Medienpruefung liest alle referenzierten Medien und prueft ihre
Pruefsummen. Beschaedigte Eintraege werden mit Archivpfad und Fehler im
Pruefbericht gemeldet. Nach ausdruecklicher Bestaetigung erstellt die App
das ZIP ohne diese Medien und leert die entsprechenden Zellwerte in allen
ausgewaehlten Tabellen. Andere Zellwerte und Spalten bleiben erhalten.
Nur vollstaendige Pfade als Zellwert werden erkannt; Listen, HTML und
externe URLs werden nicht aufgeloest.

Die Pruefung benoetigt bei grossen Archiven zusaetzliche Zeit. Das
Originalarchiv bleibt unveraendert. Fuer einen vollstaendigen Export das
Quellarchiv erneut erstellen oder eine intakte Kopie verwenden.
Andere Fehler, etwa beim Schreiben oder spaeteren Lesen, brechen den
Export weiterhin ab.

### Ecommerce-Kennung in Spaltenbezeichnungen ersetzen

Im Bereich **Spaltenbezeichnungen umbenennen** den neuen Wert ohne
fuehrenden Bindestrich eingeben, zum Beispiel `sgbttt`. Anschliessend
**Umbenennung anwenden** anklicken:

| Original | Neue Bezeichnung |
|---|---|
| `description-de_CH-ecommerce` | `description-de_CH-sgbttt` |
| `email-ecommerce` | `email-sgbttt` |

Jedes exakte Vorkommen von `-ecommerce` wird ersetzt, auch innerhalb eines
Namens. Die Regel gilt nur fuer die aktuelle Tabelle beziehungsweise das
aktuelle Excel-Blatt. Zellwerte, Medienpfade und die Auswahl bleiben
unveraendert. Suche, Checkboxen, Ersatzwert-Spaltenwahl und Vorschau zeigen
die neuen Namen. Die Mehrfachentfernung verwendet ebenfalls diese Namen.

**Umbenennung zuruecksetzen** stellt die Originalnamen wieder her.
Wiederholtes Anwenden bezieht sich immer auf die Originalnamen. Neue
gleichnamige Exportspalten werden gemeldet und sperren den Export; zur
Aufloesung den Ersatztext aendern oder betroffene Spalten abwaehlen.
Bereits im Original gleichnamige Spalten bleiben erlaubt.

Angewendete Regeln bleiben beim Blattwechsel erhalten. Nicht angewendete
Eingaben sperren Pruefung und Export; Tabellenwechsel verwirft den Entwurf.
Eine neue Quelle oder erneute CSV-Analyse setzt die Regeln zurueck.
Nach dem Anwenden die Medienpruefung erneut ausfuehren. Leere Eingaben,
fuehrende Bindestriche und Zeilenumbrueche sind nicht erlaubt. Nicht in der
CSV-Codierung darstellbare neue Namen werden mit Fehlermeldung abgelehnt.

### Mehrere Spalten per Textliste entfernen

Im Bereich **Mehrere Spalten entfernen** eine Liste einfuegen, zum Beispiel:

```text
brand-groups, brand-products, brand-product_models,
contentLocation-groups, contentLocation-products, contentLocation-product_models
```

**Spalten abwaehlen** entfernt die Treffer aus der Auswahl der aktuellen
Tabelle beziehungsweise des aktuellen Excel-Blatts. Andere Spalten bleiben
unveraendert. Kommas und Zeilenumbrueche trennen die Namen. Umgebende
Leerzeichen und doppelte Eingaben werden ignoriert. Der Abgleich verwendet
die angezeigten Namen nach einer eventuellen Umbenennung, ist exakt
und beachtet Gross-/Kleinschreibung. Gleichnamige Spalten werden alle
abgewaehlt; Teilnamen, Regex und Platzhalter werden nicht ausgewertet.

Die Rueckmeldung nennt gefundene und neu abgewaehlte Spalten sowie nicht
gefundene Namen. Die Spaltensuche schraenkt die Aktion nicht ein.
Erst der Klick uebernimmt die Eingabe; danach die Medienpruefung erneut
ausfuehren. Zur Korrektur Checkboxen oder **Alle auswaehlen** verwenden.
Ersatzregeln fuer abgewaehlte Spalten bleiben gespeichert, sind aber inaktiv.
Bei Tabellenwechsel oder erneuter Analyse wird das Textfeld geleert.
Spaltennamen mit Kommas oder Zeilenumbruechen weiterhin per Checkbox bedienen.

### Alle Werte einer Spalte ersetzen

Im Bereich **Spaltenwerte ersetzen** eine Spalte waehlen, den gewuenschten
Text eingeben und **Ersatzwert anwenden** anklicken. Beispielsweise:

- Spalte: `categories`
- Neuer Wert: `sgbttt,sgbttt_aktivitaeten_erlebnisse`

Jede Datenzeile erhaelt diesen vollstaendigen Zellwert, auch bisher leere
Zellen. Die Ueberschrift bleibt erhalten. Das Komma trennt keine neuen
Spalten auf; die CSV-Ausgabe maskiert es bei Bedarf automatisch.

Mehrere Spalten koennen eigene Regeln erhalten. Vorschau und Liste zeigen
die angewendeten Regeln. Ein leerer Ersatztext leert die Zellen.
**Regel entfernen** stellt die Originalwerte wieder her.
Abgewaehlte Spalten werden entfernt; deren Regeln sind inaktiv.

Nach einer Aenderung **Auswahl & Medien pruefen** erneut ausfuehren.
Die Medienpruefung verwendet die neuen Zellwerte. Noch nicht angewendete
Texte sperren die Pruefung bis zum Anwenden oder Verwerfen durch erneute
Spaltenwahl. Beim Blattwechsel bleiben angewendete Regeln bestehen.
Eine neue Quelle oder erneute CSV-Analyse setzt alle Regeln zurueck.
Excel-Ersatzwerte sind Text, keine Formeln. Nicht in der CSV-Zeichencodierung
darstellbare Ersatztexte werden mit Fehlermeldung abgelehnt.

## GitHub Releases

Diese Schritte benoetigen Schreibzugriff auf das Zielrepository und werden
nicht automatisch durch einen lokalen Build ausgefuehrt.

1. Quellcode inklusive Lockfile und Workflows ins eigene Repository uebernehmen.
2. GitHub Actions fuer das Repository freigeben.
3. Versionsnummer in der Paketdefinition und im Lockfile konsistent aendern.
4. Einen passenden Tag wie `v0.1.0` erstellen und bewusst pushen.
5. Die Windows-Pipeline baut, testet und erstellt danach den GitHub Release.

Der manuelle Windows-Workflow erstellt nur ein Build-Artefakt, keinen Release.
Die grossen lokalen Beispieldateien und Build-Ergebnisse werden nicht versioniert.

## GitHub Pages

1. In den Repository-Einstellungen unter **Pages** als Quelle **GitHub Actions** waehlen.
2. Bei anderem Standardbranch die [Pages-Pipeline](../../.github/workflows/pages.yml)
   entsprechend anpassen; voreingestellt ist `main`.
3. Die Pipeline manuell starten oder Aenderungen am Ordner `site` nach `main` pushen.

Das Deployment traegt den Repositorynamen automatisch in
[config.js](../../site/config.js) ein. Die Seite verlinkt auf den neuesten
veroeffentlichten GitHub Release. Ohne Release existiert noch kein nutzbarer
Download. Lokal bleibt der Link ohne Konfiguration ausgeblendet.
