import { createReadStream, createWriteStream } from "node:fs";
import { renameHeader } from "../shared/header-renaming.ts";
import { open, stat, readFile, writeFile } from "node:fs/promises";
import { Transform, Readable, type TransformCallback } from "node:stream";
import { pipeline } from "node:stream/promises";
import { parse, CsvError } from "csv-parse";
import { stringify } from "csv-stringify";
import iconv from "iconv-lite";
import * as XLSX from "@e965/xlsx";
import type { CsvEncoding, CsvOptions, TableInfo } from "../shared/contracts.ts";

export const MAX_EXCEL_BYTES = 128 * 1024 * 1024;
const MAX_EXCEL_CELLS = 2_000_000;

export function assertCsvOptions(value: CsvOptions): void {
  if (!value || !["utf8", "utf8-bom", "utf16le", "win1252"].includes(value.encoding) ||
    ![";", ",", "\t", "|"].includes(value.delimiter)) {
    throw new Error("Ungültige CSV-Einstellungen.");
  }
}

class CsvEncodingError extends Error {}

class Utf8Check extends Transform {
  private readonly decoder = new TextDecoder("utf-8", { fatal: true });
  override _transform(chunk: Buffer, _encoding: BufferEncoding, callback: TransformCallback): void {
    try {
      this.decoder.decode(chunk, { stream: true });
      callback(null, chunk);
    } catch {
      callback(new CsvEncodingError("CSV ist nicht gültig UTF-8. Bitte die Zeichencodierung ausdrücklich wählen."));
    }
  }
  override _flush(callback: TransformCallback): void {
    try { this.decoder.decode(); callback(); }
    catch { callback(new CsvEncodingError("Unvollständige UTF-8-Zeichen am Dateiende.")); }
  }
}

function codec(encoding: CsvEncoding): string {
  return encoding === "utf8-bom" ? "utf8" : encoding;
}

export async function detectCsv(path: string): Promise<{ options: CsvOptions; uncertain: boolean }> {
  const file = await open(path, "r");
  const sample = Buffer.alloc(65536);
  let bytesRead: number;
  try { ({ bytesRead } = await file.read(sample, 0, sample.length, 0)); }
  finally { await file.close(); }
  const data = sample.subarray(0, bytesRead);
  let encoding: CsvEncoding = "utf8";
  let uncertain = false;
  if (data[0] === 0xff && data[1] === 0xfe) encoding = "utf16le";
  else if (data[0] === 0xef && data[1] === 0xbb && data[2] === 0xbf) encoding = "utf8-bom";
  else if (data[0] === 0xfe && data[1] === 0xff) {
    throw new Error("UTF-16BE wird nicht unterstützt. Bitte die CSV zuvor als UTF-8 speichern.");
  } else {
    try { new TextDecoder("utf8", { fatal: true }).decode(data, { stream: true }); }
    catch { encoding = "win1252"; uncertain = true; }
    if (data.includes(0)) throw new Error("CSV enthält Nullbytes. Unterstützt sind UTF-8, Windows-1252 und UTF-16LE mit BOM.");
  }
  const text = iconv.decode(data, codec(encoding)).replace(/^\uFEFF/, "");
  const counts = new Map([";", ",", "\t", "|"].map((delimiter) => [delimiter, 0]));
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (char === '"') {
      if (quoted && text[i + 1] === '"') i++;
      else quoted = !quoted;
    } else if (!quoted) {
      if (char === "\r" || char === "\n") break;
      if (counts.has(char)) counts.set(char, counts.get(char)! + 1);
    }
  }
  const ranked = [...counts].sort((a, b) => b[1] - a[1]);
  if (ranked[0]![1] === 0 || ranked[0]![1] === ranked[1]![1]) uncertain = true;
  return { options: { encoding, delimiter: ranked[0]![0] }, uncertain };
}

export async function* csvRows(path: string, options: CsvOptions): AsyncGenerator<string[]> {
  assertCsvOptions(options);
  const source = createReadStream(path);
  const decoder = iconv.decodeStream(codec(options.encoding));
  const parser = parse({
    delimiter: options.delimiter,
    bom: true,
    max_record_size: 16 * 1024 * 1024,
    skip_empty_lines: false,
    relax_column_count: false,
  });
  const completion = (options.encoding.startsWith("utf8")
    ? pipeline(source, new Utf8Check(), decoder, parser)
    : pipeline(source, decoder, parser)
  ).then(() => null, (error: unknown) => error);
  let exhausted = false;
  try {
    for await (const record of parser) yield record as string[];
    exhausted = true;
    const error = await completion;
    if (error) throw error;
  } finally {
    source.destroy();
    parser.destroy();
    const error = await completion;
    if (exhausted && error) throw error;
  }
}

export async function inspectCsv(path: string, id: string, name: string, override?: CsvOptions): Promise<TableInfo> {
  const detected = await detectCsv(path);
  const options = override ?? detected.options;
  const rows: string[][] = [];
  let csvError: string | undefined;
  try {
    for await (const row of csvRows(path, options)) {
      rows.push(row);
      if (rows.length >= 11) break;
    }
  } catch (error) {
    if (!(error instanceof CsvError || error instanceof CsvEncodingError)) throw error;
    csvError = error.message;
  }
  if (!rows.length && !csvError) throw new Error(`Leere CSV-Datei: ${name}`);
  return {
    id, sourceName: name, headers: rows[0] ?? [], preview: rows.slice(1), csv: options,
    csvError,
    needsCsvConfirmation: Boolean(csvError) || (!override && detected.uncertain),
  };
}

function assertCsvText(value: string, encoding: CsvEncoding, label: string): void {
  if (iconv.decode(iconv.encode(value, codec(encoding)), codec(encoding), { stripBOM: false }) !== value) {
    throw new Error(`${label} ist in ${encoding} nicht verlustfrei darstellbar. Bitte UTF-8 verwenden.`);
  }
}

export async function filterCsv(
  source: string,
  target: string,
  options: CsvOptions,
  columns: number[],
  visit: (value: string) => void,
  onRows: (count: number) => void,
  replacements: ReadonlyMap<number, string> = new Map(),
  headerReplacement?: string,
  cleanReference: (value: string) => string = (value) => value,
): Promise<void> {
  for (const column of columns) {
    const value = replacements.get(column);
    if (value !== undefined) assertCsvText(value, options.encoding, `Ersatztext für Spalte ${column + 1}`);
  }
  const file = await open(source, "r");
  const buffer = Buffer.alloc(65536);
  let sample: string;
  try {
    const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
    sample = iconv.decode(buffer.subarray(0, bytesRead), codec(options.encoding));
  } finally { await file.close(); }
  const recordDelimiter = sample.includes("\r\n") ? "\r\n" : sample.includes("\r") ? "\r" : "\n";
  async function* selectedRows(): AsyncGenerator<string[]> {
    let rows = 0;
    for await (const row of csvRows(source, options)) {
      if (columns.some((index) => index >= row.length)) {
        throw new Error("CSV-Spalten haben sich verändert. Bitte erneut analysieren.");
      }
      const values = columns.map((index) => {
        if (rows > 0) return cleanReference(replacements.get(index) ?? row[index]!);
        const header = renameHeader(row[index]!, headerReplacement);
        if (header !== row[index]) assertCsvText(header, options.encoding, `Spaltenbezeichnung ${index + 1}`);
        return header;
      });
      if (rows++ > 0) values.forEach(visit);
      if (rows % 2000 === 0) onRows(rows);
      yield values;
    }
    onRows(rows);
  }
  const serializer = stringify({ delimiter: options.delimiter, record_delimiter: recordDelimiter, quoted_empty: true });
  serializer.setEncoding("utf8");
  await pipeline(
    Readable.from(selectedRows()),
    serializer,
    iconv.encodeStream(codec(options.encoding), {
      addBOM: options.encoding === "utf8-bom" || options.encoding === "utf16le",
    }),
    createWriteStream(target, { flags: "w" }),
  );
}

export async function readWorkbook(path: string): Promise<XLSX.WorkBook> {
  if ((await stat(path)).size > MAX_EXCEL_BYTES) {
    throw new Error("Excel-Dateien sind auf 128 MiB begrenzt. Bitte grosse Tabellen als CSV exportieren.");
  }
  const workbook = XLSX.read(await readFile(path), { type: "buffer", cellDates: false, cellFormula: true, cellStyles: false });
  for (const name of workbook.SheetNames) {
    const sheet = workbook.Sheets[name]!;
    if (sheet["!ref"]) {
      const range = XLSX.utils.decode_range(sheet["!ref"]);
      if ((range.e.r + 1) * (range.e.c + 1) > MAX_EXCEL_CELLS) {
        throw new Error(`Excel-Blatt „${name}“ überschreitet die Grenze von 2 Millionen Zellen. Bitte CSV verwenden.`);
      }
    }
  }
  return workbook;
}

export function sheetRows(sheet: XLSX.WorkSheet): (string | number | boolean | null)[][] {
  if (!sheet["!ref"]) return [];
  return XLSX.utils.sheet_to_json(sheet, {
    header: 1, defval: null, raw: true, blankrows: true,
    range: { s: { r: 0, c: 0 }, e: XLSX.utils.decode_range(sheet["!ref"]).e },
  });
}

export function inspectWorkbook(workbook: XLSX.WorkBook, prefix: string, sourceName: string): TableInfo[] {
  return workbook.SheetNames.map((name, index) => {
    const sheet = workbook.Sheets[name]!;
    const ref = sheet["!ref"];
    const previewSheet = ref ? { ...sheet, "!ref": XLSX.utils.encode_range({
      s: { r: 0, c: 0 },
      e: { r: Math.min(10, XLSX.utils.decode_range(ref).e.r), c: XLSX.utils.decode_range(ref).e.c },
    }) } : sheet;
    const rows = sheetRows(previewSheet);
    return {
      id: `${prefix}:${index}`, sourceName, sheetName: name,
      headers: (rows[0] ?? []).map((value) => String(value ?? "")),
      preview: rows.slice(1).map((row) => row.map((value) => String(value ?? ""))),
      needsCsvConfirmation: false,
    };
  });
}

export function filterWorkbook(
  workbook: XLSX.WorkBook,
  choices: Map<string, number[]>,
  visit: (value: string) => void,
  replacements: ReadonlyMap<string, ReadonlyMap<number, string>> = new Map(),
  headerReplacements: ReadonlyMap<string, string> = new Map(),
  cleanReference: (value: string) => string = (value) => value,
): XLSX.WorkBook {
  const output = XLSX.utils.book_new();
  for (const name of workbook.SheetNames) {
    const source = workbook.Sheets[name]!;
    const columns = choices.get(name);
    if (!columns) throw new Error(`Spaltenwahl fehlt für Blatt: ${name}`);
    const rows = sheetRows(source);
    const result = rows.map((row, rowIndex) => columns.map((column) => {
      const replacement = rowIndex > 0 ? replacements.get(name)?.get(column) : undefined;
      if (replacement !== undefined) {
        const value = cleanReference(replacement);
        visit(value);
        return value;
      }
      const cell = source[XLSX.utils.encode_cell({ r: rowIndex, c: column })];
      if (cell?.f && (cell.v === undefined || cell.v === null)) {
        throw new Error(`Formel ohne gespeichertes Ergebnis: ${name}!${XLSX.utils.encode_cell({ r: rowIndex, c: column })}`);
      }
      if (cell?.t === "e") throw new Error(`Excel-Fehlerwert: ${name}!${XLSX.utils.encode_cell({ r: rowIndex, c: column })}`);
      const value = row[column] ?? null;
      if (rowIndex === 0 && typeof value === "string") {
        return renameHeader(value, headerReplacements.get(name));
      }
      if (rowIndex > 0 && value !== null) {
        const cleaned = cleanReference(String(value));
        visit(cleaned);
        if (cleaned !== String(value)) return cleaned;
      }
      return value;
    }));
    XLSX.utils.book_append_sheet(output, XLSX.utils.aoa_to_sheet(result), name);
  }
  return output;
}

export async function writeWorkbook(workbook: XLSX.WorkBook, path: string): Promise<void> {
  await writeFile(path, XLSX.write(workbook, { type: "buffer", bookType: "xlsx", compression: true }));
}
