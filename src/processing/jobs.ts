import { copyFile, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { headerReplacementError, headerConflicts } from "../shared/header-renaming.ts";
import { basename, extname, join } from "node:path";
import { normalizeReference, openArchive, extractEntry, inspectMedia, writeArchive, type OutputTable } from "./archive.ts";
import {
  inspectCsv, inspectWorkbook, readWorkbook, filterCsv, filterWorkbook, writeWorkbook, MAX_EXCEL_BYTES,
} from "./tables.ts";
import type {
  Analysis, CsvOptions, Progress, ReferenceReport, Selection, TableInfo,
} from "../shared/contracts.ts";

interface SourceFile {
  name: string;
  path: string;
  kind: "csv" | "excel";
  tableIds: string[];
}

interface Manifest {
  sourcePath: string;
  sourceSize: number;
  sourceMtime: number;
  isZip: boolean;
  files: SourceFile[];
  media: { name: string; size: number }[];
  analysis: Analysis;
}

interface Prepared {
  tables: OutputTable[];
  mediaNames: string[];
  report: ReferenceReport;
}

const noopProgress = (_value: Progress): void => {};
const kindFor = (name: string): SourceFile["kind"] | null => {
  const extension = extname(name).toLowerCase();
  return extension === ".csv" ? "csv" : [".xlsx", ".xls"].includes(extension) ? "excel" : null;
};

async function loadManifest(workspace: string, sourcePath: string): Promise<Manifest> {
  const manifest: Manifest = JSON.parse(await readFile(join(workspace, "manifest.json"), "utf8"));
  const current = await stat(sourcePath);
  if (manifest.sourcePath !== sourcePath || current.size !== manifest.sourceSize ||
    current.mtimeMs !== manifest.sourceMtime) {
    throw new Error("Die Quelldatei wurde verändert. Bitte erneut öffnen und analysieren.");
  }
  return manifest;
}

export async function analyze(
  sourcePath: string,
  workspace: string,
  progress = noopProgress,
  overrides: Record<string, CsvOptions> = {},
): Promise<Analysis> {
  await mkdir(workspace, { recursive: true });
  const sourceStat = await stat(sourcePath);
  if (!sourceStat.isFile()) throw new Error("Die Quelle ist keine Datei.");
  const isZip = extname(sourcePath).toLowerCase() === ".zip";
  const files: SourceFile[] = [];
  const media: Manifest["media"] = [];
  const existingManifest = join(workspace, "manifest.json");
  let reuse: Manifest | null = null;
  try { await stat(existingManifest); reuse = await loadManifest(workspace, sourcePath); }
  catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
  }
  if (reuse) {
    files.push(...reuse.files);
    media.push(...reuse.media);
  } else if (isZip) {
    const source = await openArchive(sourcePath);
    try {
      for (const entry of source.entries) {
        const kind = kindFor(entry.fileName);
        if (!kind) {
          media.push({ name: entry.fileName, size: entry.uncompressedSize });
          continue;
        }
        if (kind === "excel" && entry.uncompressedSize > MAX_EXCEL_BYTES) {
          throw new Error(`Excel-Datei über 128 MiB: ${entry.fileName}. Bitte als CSV exportieren.`);
        }
        const path = join(workspace, `source-${files.length}${extname(entry.fileName).toLowerCase()}`);
        progress({ phase: "analyze", detail: `Tabelle lesen: ${entry.fileName}` });
        await extractEntry(source.zip, entry, path);
        files.push({ name: entry.fileName, path, kind, tableIds: [] });
      }
    } finally { source.zip.close(); }
  } else {
    const kind = kindFor(sourcePath);
    if (!kind) throw new Error("Unterstützt werden ZIP, CSV, XLSX und XLS.");
    if (kind === "excel" && sourceStat.size > MAX_EXCEL_BYTES) {
      throw new Error("Excel-Dateien sind auf 128 MiB begrenzt. Bitte CSV verwenden.");
    }
    const path = join(workspace, `source-0${extname(sourcePath).toLowerCase()}`);
    progress({ phase: "analyze", detail: "Lokale Arbeitskopie erstellen" });
    await copyFile(sourcePath, path);
    files.push({ name: basename(sourcePath), path, kind, tableIds: [] });
  }
  if (!files.length) throw new Error("Das Archiv enthält keine CSV-, XLSX- oder XLS-Datei.");
  const tables: TableInfo[] = [];
  for (const [index, file] of files.entries()) {
    progress({ phase: "analyze", detail: `Spalten analysieren: ${file.name}` });
    const found = file.kind === "csv"
      ? [await inspectCsv(file.path, `file-${index}`, file.name, overrides[`file-${index}`])]
      : inspectWorkbook(await readWorkbook(file.path), `file-${index}`, file.name);
    file.tableIds = found.map((table) => table.id);
    tables.push(...found);
  }
  const warnings = [
    "Medienreferenzen: vollständiger relativer Archivpfad als Zellwert. Listen, HTML und externe URLs werden nicht aufgelöst.",
  ];
  if (files.some((file) => file.kind === "excel")) {
    warnings.push("Excel wird als XLSX mit Datenwerten gespeichert. Keine Garantie für Formatierungen, Makros oder Diagramme; Formeln werden durch gespeicherte Ergebnisse ersetzt.");
  }
  if (tables.some((table) => table.needsCsvConfirmation)) {
    warnings.push("CSV-Erkennung ist nicht eindeutig. Bitte Codierung und Trennzeichen prüfen und erneut analysieren.");
  }
  for (const table of tables) {
    if (table.csvError) warnings.push(`CSV-Lesefehler in ${table.sourceName}: ${table.csvError}. Export bleibt gesperrt.`);
  }
  const analysis: Analysis = {
    sourcePath, sourceName: basename(sourcePath), sourceBytes: sourceStat.size,
    tables, mediaCount: media.length, warnings,
  };
  const manifest: Manifest = {
    sourcePath, sourceSize: sourceStat.size, sourceMtime: sourceStat.mtimeMs,
    isZip, files, media, analysis,
  };
  await writeFile(existingManifest, JSON.stringify(manifest), "utf8");
  return analysis;
}

export async function prepare(
  sourcePath: string,
  workspace: string,
  selections: Selection[],
  progress = noopProgress,
): Promise<ReferenceReport> {
  const manifest = await loadManifest(workspace, sourcePath);
  if (!Array.isArray(selections) || selections.length !== manifest.analysis.tables.length) {
    throw new Error("Für jede Tabelle ist eine Spaltenwahl erforderlich.");
  }
  const selected = new Map<string, Selection>();
  for (const selection of selections) {
    const table = manifest.analysis.tables.find((candidate) => candidate.id === selection.tableId);
    if (!table || selected.has(selection.tableId) || !Array.isArray(selection.columns) ||
      selection.columns.some((column) => !Number.isInteger(column) || column < 0 || column >= table.headers.length) ||
      new Set(selection.columns).size !== selection.columns.length ||
      (table.headers.length > 0 && selection.columns.length === 0)) {
      throw new Error("Ungültige oder leere Spaltenauswahl.");
    }
    if (table.needsCsvConfirmation) throw new Error("Bitte unsichere CSV-Einstellungen zuerst erneut analysieren.");
    if (table.csv && selection.csv &&
      (table.csv.encoding !== selection.csv.encoding || table.csv.delimiter !== selection.csv.delimiter)) {
      throw new Error("CSV-Einstellungen wurden verändert. Bitte erneut analysieren.");
    }
    if (selection.replacements !== undefined && (
      !Array.isArray(selection.replacements) ||
      selection.replacements.some((rule) => !rule || !Number.isInteger(rule.column) ||
        rule.column < 0 || rule.column >= table.headers.length || typeof rule.value !== "string") ||
      new Set(selection.replacements.map((rule) => rule.column)).size !== selection.replacements.length
    )) {
      throw new Error("Ungültige Ersatzregeln: Jede vorhandene Spalte darf genau einen Ersatztext erhalten.");
    }
    if (selection.headerReplacement !== undefined) {
      const error = headerReplacementError(selection.headerReplacement);
      if (error) throw new Error(error);
      const conflicts = headerConflicts(table.headers, selection.columns, selection.headerReplacement);
      if (conflicts.length) {
        throw new Error(`Namenskonflikt in ${table.sourceName}${table.sheetName ? ` / ${table.sheetName}` : ""}: ${conflicts.join(", ")}`);
      }
    }
    selected.set(selection.tableId, { ...selection, columns: [...selection.columns].sort((a, b) => a - b) });
  }
  const byPath = new Map<string, string[]>();
  for (const file of manifest.media) {
    const key = normalizeReference(file.name);
    const names = byPath.get(key) ?? [];
    names.push(file.name);
    byPath.set(key, names);
  }
  const kept = new Set<string>();
  const missing = new Set<string>();
  const ambiguous = new Set<string>();
  let issueCount = 0;
  const visit = (value: string): void => {
    const key = normalizeReference(value);
    if (!key || /^[a-z][a-z0-9+.-]*:\/\//i.test(key) || key.startsWith("data:")) return;
    const matches = byPath.get(key);
    if (matches?.length === 1) {
      kept.add(matches[0]!);
    } else if (matches && matches.length > 1) {
      issueCount++;
      if (ambiguous.size < 1000) ambiguous.add(value);
    } else if (/^[^<>:"|?*\r\n]*\/[^/]+\.[a-z0-9]{1,12}$/i.test(key) ||
      /^[^<>:"|?*\r\n/]+\.(jpg|jpeg|png|gif|webp|svg|pdf|mp4|mov|mp3|wav|avif|tif|tiff|docx|zip)$/i.test(key)) {
      issueCount++;
      if (missing.size < 1000) missing.add(value);
    }
  };
  async function writeTables(
    visitValue: (value: string) => void,
    cleanReference: (value: string) => string,
  ): Promise<OutputTable[]> {
    const outputTables: OutputTable[] = [];
    const outputNames = new Set<string>();
    for (const [index, file] of manifest.files.entries()) {
      const path = join(workspace, `filtered-${index}.${file.kind === "csv" ? "csv" : "xlsx"}`);
      const archiveName = file.kind === "csv" ? file.name : file.name.replace(/\.(xlsx|xls)$/i, ".xlsx");
      if (outputNames.has(archiveName) || manifest.media.some((media) => media.name === archiveName)) {
        throw new Error(`Namenskonflikt im Ergebnis: ${archiveName}`);
      }
      outputNames.add(archiveName);
      progress({ phase: "prepare", detail: `Tabelle filtern: ${file.name}` });
      if (file.kind === "csv") {
        const table = manifest.analysis.tables.find((candidate) => candidate.id === file.tableIds[0])!;
        const selection = selected.get(table.id)!;
        await filterCsv(file.path, path, table.csv!, selection.columns, visitValue, (count) =>
          progress({ phase: "prepare", detail: `${file.name}: ${count.toLocaleString("de-CH")} Zeilen` }),
        new Map(selection.replacements?.map((rule) => [rule.column, rule.value])), selection.headerReplacement, cleanReference);
      } else {
        const workbook = await readWorkbook(file.path);
        const choices = new Map(file.tableIds.map((id) => {
          const table = manifest.analysis.tables.find((candidate) => candidate.id === id)!;
          return [table.sheetName!, selected.get(id)!.columns];
        }));
        const replacements = new Map(file.tableIds.map((id) => {
          const table = manifest.analysis.tables.find((candidate) => candidate.id === id)!;
          return [table.sheetName!, new Map(selected.get(id)!.replacements?.map((rule) => [rule.column, rule.value]))];
        }));
        const headerReplacements = new Map<string, string>();
        for (const id of file.tableIds) {
          const value = selected.get(id)!.headerReplacement;
          if (value !== undefined) {
            const table = manifest.analysis.tables.find((candidate) => candidate.id === id)!;
            headerReplacements.set(table.sheetName!, value);
          }
        }
        await writeWorkbook(filterWorkbook(workbook, choices, visitValue, replacements, headerReplacements, cleanReference), path);
      }
      outputTables.push({ path, archiveName });
    }
    return outputTables;
  }
  const outputTables = await writeTables(visit, (value) => value);
  const damaged = manifest.isZip ? await inspectMedia(sourcePath, [...kept], progress) : [];
  if (damaged.length) {
    const invalid = new Set(damaged.map((item) => normalizeReference(item.name)));
    for (const item of damaged) kept.delete(item.name);
    await writeTables(() => {}, (value) => invalid.has(normalizeReference(value)) ? "" : value);
  }
  await loadManifest(workspace, sourcePath);
  const keptFiles = manifest.media.filter((file) => kept.has(file.name));
  const report: ReferenceReport = {
    keptFiles: keptFiles.length,
    removedFiles: manifest.media.length - keptFiles.length,
    keptBytes: keptFiles.reduce((sum, file) => sum + file.size, 0),
    missing: [...missing], ambiguous: [...ambiguous], damaged, issueCount: issueCount + damaged.length,
  };
  const prepared: Prepared = { tables: outputTables, mediaNames: [...kept], report };
  await writeFile(join(workspace, "prepared.json"), JSON.stringify(prepared), "utf8");
  return report;
}

export async function exportPrepared(
  sourcePath: string,
  workspace: string,
  partialPath: string,
  progress = noopProgress,
): Promise<void> {
  const manifest = await loadManifest(workspace, sourcePath);
  const prepared: Prepared = JSON.parse(await readFile(join(workspace, "prepared.json"), "utf8"));
  await writeArchive(manifest.isZip ? sourcePath : null, prepared.tables, prepared.mediaNames, partialPath, progress);
}
