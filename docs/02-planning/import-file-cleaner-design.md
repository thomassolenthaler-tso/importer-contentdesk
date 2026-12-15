---
title: Import File Cleaner - freigegebener Entwurf
version: 1.0
last_updated: 2026-12-15
author: Projektteam
status: review
related_docs: []
---

# Import File Cleaner

## 1. Ziel und Freigabe

Eine lokale Windows-Desktop-App bereinigt Importtabellen und entfernt nicht
referenzierte Medien aus Exportarchiven. GitHub Pages dient nur als
Download-Seite. Alle Nutzdaten werden lokal verarbeitet.

Der fachliche Entwurf wurde am 2026-12-15 im Dialog freigegeben. Dieses Dokument
wartet auf die abschliessende Dokumentfreigabe. Eine Implementierung besteht
zum Zeitpunkt der Erstellung noch nicht.

## 2. Ausgangslage und Quellen

Im Projekt existieren die Ordner `input` und `output`, noch kein Quellcode und
kein Git-Repository. Der vom Nutzer genannte Beispielordner heisst hier
tatsaechlich `input`, nicht `inputs`.

Die fuenf ZIP-Beispiele enthalten jeweils eine CSV-Datei und Mediendateien.
Die Archivgroessen reichen von etwa 0,84 MB bis 753 MB. Das kleinste Beispiel
ist [pim-export-heidiland-2.zip](../../input/pim-export-heidiland-2.zip).
Dessen CSV verwendet Semikolons und referenziert Medien ueber relative
Archivpfade nach dem Muster `files/<id>/image/<dateiname>.jpg`.

Diese Beobachtungen belegen weder Excel-Unterstuetzung noch die Verarbeitung
von Archiven ueber 2 GB. Beides sind neue Anforderungen und separat zu testen.

## 3. Architektur und Alternativen

Gewaehlter Ansatz: Electron mit TypeScript. Die groessere Distribution wird
zugunsten eines gemeinsamen Technologie-Stacks akzeptiert.

Eine reine Browser-App wurde wegen der unterschiedlichen Unterstuetzung beim
Speichern grosser Dateien verworfen. Tauri mit Rust waere schlanker, wuerde
aber einen weiteren Technologie-Stack benoetigen.

### Komponenten

| Komponente | Aufgabe | Schnittstelle und Abhaengigkeiten |
|---|---|---|
| Oberflaeche | Dateiliste, Spaltenwahl, Vorschau, Fortschritt | Eng begrenzte Preload-API; kein direkter Dateisystemzugriff |
| Desktop-Hauptprozess | Dialoge, Auftragsverwaltung, Worker-Lebenszyklus | Validierte IPC-Aufrufe, lokale Dateipfade |
| Verarbeitungs-Worker | Analyse, Filterung, Referenzsuche, Export | Auftragsparameter, Fortschritts- und Fehlermeldungen |
| Tabellenadapter | CSV- und Excel-spezifische Verarbeitung | Tabellenmetadaten, Spaltenindizes, Zeilenwerte |
| Archivverarbeitung | ZIP64, Eintragsstreams, temporaere Ausgabe | Lokale Dateien und Tabellenadapter |
| Download-Seite | Windows-Download und Hinweise | Link auf einen tatsaechlich publizierten GitHub Release |

```mermaid
flowchart LR
    U[Windows-Oberflaeche] --> P[Preload / validierte IPC]
    P --> M[Desktop-Hauptprozess]
    M --> W[Verarbeitungs-Worker]
    W --> T[CSV / Excel]
    W --> Z[ZIP64 / Medienstreams]
    Z --> O[Neues ZIP auf Festplatte]
    T --> Z
```

### Vorgesehene Projektstruktur

```text
src\
  main\          Desktop-Start, Dialoge, Auftragsverwaltung
  preload\       Eng begrenzte Desktop-API
  renderer\      Deutsche Bedienoberflaeche
  processing\    Worker, Tabellenadapter, Medienreferenzen, ZIP
  shared\        Typisierte Auftrags- und Ereignisvertraege
tests\           Fokussierte Funktions- und Integrationstests
docs\
  02-planning\   Dieser Entwurf und Umsetzungsplan
  03-implementation\ Verifizierte technische Dokumentation
  06-tutorials\  Einrichtung und Nutzung
site\            Statische GitHub-Pages-Download-Seite
.github\
  workflows\     Pruefungen und Windows-Paketierung
input\           Unveraenderte vorhandene Beispiele
output\          Vorhandener lokaler Ausgabeordner
```

Diese Struktur ist geplant, nicht bereits implementiert. Bibliotheken und
Versionen werden erst bei der Umsetzung ausgewaehlt und im Lockfile fixiert.

## 4. Bedienablauf

1. Eine ZIP-, CSV-, XLSX- oder XLS-Datei auswaehlen.
2. Gefundene Tabellen beziehungsweise Arbeitsblaetter anzeigen.
3. Alle Spalten anfangs aktivieren; per Suche und Checkboxen auswaehlbar machen.
4. Eine begrenzte Vorschau der behaltenen Spalten anzeigen.
5. Medienreferenzen pruefen und Probleme vor dem Export melden.
6. Ziel per Windows-Dialog waehlen und ein neues ZIP schreiben.
7. Fortschritt und Abschluss beziehungsweise Fehler eindeutig anzeigen.

Die Spaltenwahl erfolgt nach Position, damit doppelte Ueberschriften nicht
verwechselt werden. Reihenfolge von Zeilen und behaltenen Spalten bleibt
erhalten. Ohne ausgewaehlte Spalte einer nicht leeren Tabelle wird der Export
mit einer konkreten Meldung blockiert.

## 5. Daten- und Medienregeln

- Originaldateien bleiben unveraendert. Ein Original darf kein Ausgabeziel sein.
- Alle unterstuetzten Tabellen eines Archivs werden beruecksichtigt.
- Medien werden nur behalten, wenn mindestens eine behaltene Tabellenzelle
  sie ueber einen relativen Archivpfad referenziert.
- Referenzen beziehen sich auf das Archivwurzelverzeichnis; Backslashes und
  ein fuehrendes `./` duerfen fuer den Vergleich normalisiert werden.
- Archivpfade duerfen nicht ausserhalb des Archivs aufgeloest werden.
- Kein unscharfer Abgleich anhand blosser Dateinamen.
- Fehlende und mehrdeutige Referenzen werden gemeldet und vor dem Export
  zur Bestaetigung vorgelegt. Es gibt keine stille Ersatzauswahl.
- Nicht referenzierte Nicht-Tabellendateien werden nicht exportiert.
- Mehrere Tabellen teilen sich die Vereinigungsmenge ihrer Medienreferenzen.
- Behaltene Medien werden bytegetreu und mit ihren Archivpfaden uebernommen.
- Bei einer einzelnen Tabelle ohne Medienquelle werden fehlende referenzierte
  Dateien gemeldet; es erfolgt kein automatischer Zugriff auf Nachbarordner.
- Externe URLs werden nicht heruntergeladen.

Erweiterte Referenzformate, etwa Listen oder eingebettete HTML-Inhalte,
muessen anhand konkreter Eingabebeispiele spezifiziert werden. Sie gelten
nicht automatisch als unterstuetzte Pfadreferenzen.

## 6. Tabellenformate

### CSV

Trennzeichen, unterstuetzte Zeichencodierung und Zeilenenden werden erhalten.
Felder mit Trennzeichen, Anfuehrungszeichen und Zeilenumbruechen muessen
korrekt geparst und geschrieben werden. Mehrdeutige Erkennung fuehrt zu
einer Benutzerauswahl, nicht zu einer stillen Umwandlung.

### Excel

XLSX und XLS werden als Datentabellen mit separater Spaltenwahl je Arbeitsblatt
behandelt. Die erste Zeile dient als Spaltenkopf. Ausgabeformat ist XLSX,
auch bei XLS-Eingaben; daraus entstehende Namenskonflikte blockieren den Export.

Zellwerte bleiben erhalten. Formeln werden durch gespeicherte Ergebniswerte
ersetzt, nicht neu berechnet. Fehlt ein Ergebniswert, muss dies vor dem Export
als Fehler gemeldet werden. Eine formatgetreue Arbeitsmappenkopie ist nicht
Bestandteil dieser Version. Makros, Diagramme und Formatierungen werden nicht
garantiert erhalten; die Oberflaeche weist darauf hin.

## 7. Grosse Dateien, Fehler und Grenzen

Archive ueber 2 GB sind eine Kernanforderung. Archivleser und -schreiber
muessen ZIP64 und dateibasierte Streams unterstuetzen.

CSV und Medien werden stueckweise verarbeitet; der Gesamtinhalt darf nicht
in einem grossen Speicherpuffer aufgebaut werden. Die Medienauswahl erfordert
zunaechst die Referenzanalyse der gefilterten Tabellen, anschliessend den Export.
Vorschau und Fortschrittsmeldungen bleiben begrenzt.

Excel hat gesonderte Speichergrenzen. Die Unterstuetzung eines ZIPs ueber
2 GB ist keine Zusage fuer einzelne Excel-Dateien dieser Groesse. Konkrete
Excel-Grenzen werden anhand der gewaehlten Bibliothek und Tests dokumentiert.

Die Ausgabe entsteht zuerst als eindeutig benannte temporaere Datei im
Zielordner. Erst nach erfolgreichem Abschluss wird sie als fertiges ZIP
uebernommen. Bestehende Ziele erfordern eine explizite Bestaetigung.
Abbruch und Fehler entfernen nur die eigenen temporaeren Dateien.
Aufraeumfehler werden ebenfalls angezeigt.

Defekte oder verschluesselte Dateien, unzulaessige beziehungsweise doppelte
Archivpfade und nicht unterstuetzte Formate fuehren zu konkreten Meldungen.
Verschachtelte ZIPs werden nicht rekursiv verarbeitet.

## 8. Verifikation und Abnahmekriterien

| Bereich | Erwarteter Nachweis |
|---|---|
| Spaltenfilter | Abgewaehlte Spalten fehlen; andere Werte und Reihenfolgen bleiben erhalten |
| CSV | Semikolon/Komma, Quotes, mehrzeilige Werte, Umlaute und Codierungsfehler |
| Excel | Mehrere Blaetter, XLS-Umwandlung, Werte und Formelergebnis-Behandlung |
| Medien | Referenzierte Medien bleiben bytegleich; nicht referenzierte fehlen |
| Referenzfehler | Fehlende und mehrdeutige Pfade werden sichtbar behandelt |
| Archiv | Verzeichnisstruktur, Unicode-Pfade, ZIP64 und Wiederoeffnen des Ergebnisses |
| Grosse Dateien | Echter Ein- und Ausgabe-Test ueber 2 GB; Spitzen-Speichernutzung protokollieren |
| Ressourcen | Bei gleichem Tabellenumfang darf RAM nicht proportional zum Medienvolumen wachsen |
| Abbruch/Fehler | Keine beschaedigte Ausgabe als Erfolg; Original bleibt unveraendert |
| Windows | Installierbare App startet und fuehrt den vollstaendigen Ablauf aus |

Die vorhandenen Beispiele dienen als Integrationsfaelle. Ein grosser
synthetischer Testfall ergaenzt sie. Sein Laufzeit- und Plattenbedarf wird
explizit gemacht; grosse Testdateien werden nicht versioniert.

## 9. Verteilung und Scope

Die App wird als Windows-Installer paketiert. Eine statische GitHub-Pages-Seite
verlinkt den Installer in GitHub Releases. Keine Datenverarbeitung auf GitHub.
Repository, Pages-Konfiguration und veroeffentlichter Release existieren
hier noch nicht und duerfen nicht als vorhanden dargestellt werden.

Codesignierung und Veroeffentlichung sind separate Schritte. Ohne Signierung
kann Windows Sicherheitswarnungen anzeigen. Keine automatischen Updates,
Cloud-Dienste, Benutzerkonten oder Unterstuetzung weiterer Betriebssysteme
in dieser ersten Version.
