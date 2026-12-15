import { test } from "node:test";
import assert from "node:assert/strict";
import { createWriteStream } from "node:fs";
import { mkdtemp, mkdir, writeFile, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import * as yazl from "yazl";
import * as XLSX from "@e965/xlsx";
import iconv from "iconv-lite";
import { analyze, prepare, exportPrepared } from "../src/processing/jobs.ts";
import { openArchive, validateArchivePath } from "../src/processing/archive.ts";
import { csvRows } from "../src/processing/tables.ts";
import type { Analysis, Selection } from "../src/shared/contracts.ts";
import { matchColumnList } from "../src/renderer/column-list.ts";
import { renameHeader, headerConflicts, headerReplacementError } from "../src/shared/header-renaming.ts";

test("Spaltenumbenennung: wörtliche Teilzeichenfolge, alle Vorkommen und exakte Schreibweise", () => {
  assert.equal(renameHeader("description-de_CH-ecommerce", "sgbttt"), "description-de_CH-sgbttt");
  assert.equal(renameHeader("email-ecommerce", "sgbttt"), "email-sgbttt");
  assert.equal(renameHeader("name-ecommerce-extra-ecommerce", "sgbttt"), "name-sgbttt-extra-sgbttt");
  assert.equal(renameHeader("email-ECOMMERCE", "sgbttt"), "email-ECOMMERCE");
  assert.equal(renameHeader("ecommerce"), "ecommerce");
  assert.equal(renameHeader("email-ecommerce", "$&"), "email-$&");
  assert.equal(renameHeader("email-ecommerce"), "email-ecommerce");
});

test("Neue Headerkonflikte nur zwischen unterschiedlichen Originalnamen in behaltenen Spalten", () => {
  const headers = ["email-ecommerce", "email-sgbttt", "email-ecommerce"];
  assert.deepEqual(headerConflicts(headers, [0, 1, 2], "sgbttt"), ["email-sgbttt"]);
  assert.deepEqual(headerConflicts(headers, [0, 2], "sgbttt"), []);
  assert.deepEqual(headerConflicts(headers, [0, 1, 2]), []);
  assert.equal(headerReplacementError("sgbttt"), undefined);
  for (const invalid of ["", "-sgbttt", " sgbttt", "sgbttt ", "sgb\ntext", "sgb\0text", null, 42]) {
    assert.ok(headerReplacementError(invalid));
  }
});

test("CSV und Excel: umbenannte Kopfzeilen, unveränderte Daten und Medien; Regel bleibt blattbezogen", async () => {
  await fixture(async (root, work) => {
    const source = join(root, "source.zip");
    const headers = ["sku", "description-de_CH-ecommerce", "email-ecommerce", "image-ecommerce", "omit-ecommerce"];
    const values = ["001", "Wert-ecommerce", "test-ecommerce@example.test", "files/image-ecommerce.jpg", "weg"];
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([headers, values]), "A");
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([headers, values]), "B");
    await zipFixture(source, {
      "data.csv": `${headers.join(";")}\r\n${values.join(";")}\r\n`,
      "data.xlsx": XLSX.write(book, { type: "buffer", bookType: "xlsx" }),
      "files/image-ecommerce.jpg": "unchanged media",
    });
    const original = await readFile(source);
    const analysis = await analyze(source, work);
    const selected = selections(analysis, [0, 1, 2, 3]);
    for (const selection of selected) {
      const table = analysis.tables.find((candidate) => candidate.id === selection.tableId)!;
      if (table.sheetName !== "B") selection.headerReplacement = "sgbttt";
    }
    const report = await prepare(source, work, selected);
    assert.equal(report.keptFiles, 1);
    assert.equal(report.issueCount, 0);
    const target = join(root, "result.zip");
    await exportPrepared(source, work, target);
    const files = await archiveFiles(target);
    const renamed = ["sku", "description-de_CH-sgbttt", "email-sgbttt", "image-sgbttt"];
    assert.equal(files.get("data.csv")!.toString(), `${renamed.join(";")}\r\n${values.slice(0, 4).join(";")}\r\n`);
    const output = XLSX.read(files.get("data.xlsx"), { type: "buffer" });
    assert.deepEqual(XLSX.utils.sheet_to_json(output.Sheets.A!, { header: 1 }), [renamed, values.slice(0, 4)]);
    assert.deepEqual(XLSX.utils.sheet_to_json(output.Sheets.B!, { header: 1 }), [headers.slice(0, 4), values.slice(0, 4)]);
    assert.equal(files.get("files/image-ecommerce.jpg")!.toString(), "unchanged media");
    assert.deepEqual(await readFile(source), original);
    for (const selection of selected) selection.headerReplacement = "other";
    await prepare(source, work, selected);
    assert.match((await readFile(join(work, "filtered-0.csv"), "utf8")), /description-de_CH-other;email-other/);
    for (const selection of selected) delete selection.headerReplacement;
    await prepare(source, work, selected);
    assert.match((await readFile(join(work, "filtered-0.csv"), "utf8")), /description-de_CH-ecommerce;email-ecommerce/);
  });
});

test("Worker-Validierung: Headerkonflikte, ungültige Regeln und nicht darstellbare neue CSV-Namen", async () => {
  await fixture(async (root, work) => {
    const source = join(root, "source.csv");
    await writeFile(source, iconv.encode("email-ecommerce;email-sgbttt\nalt;Grüezi\n", "win1252"));
    const analysis = await analyze(source, work, undefined, { "file-0": { encoding: "win1252", delimiter: ";" } });
    const selected = selections(analysis);
    selected[0]!.headerReplacement = "sgbttt";
    await assert.rejects(prepare(source, work, selected), /Namenskonflikt.*email-sgbttt/);
    selected[0]!.columns = [0];
    await prepare(source, work, selected);
    for (const invalid of ["", "-sgbttt", "value\nbad", null, 42]) {
      const request = JSON.parse(JSON.stringify([{ ...selected[0], headerReplacement: invalid }]));
      await assert.rejects(prepare(source, work, request), /Bitte einen neuen Wert/);
    }
    selected[0]!.headerReplacement = "🌍";
    await assert.rejects(prepare(source, work, selected), /Spaltenbezeichnung.*nicht verlustfrei/);
  });
});

test("Spaltenliste: Kommas, Zeilenumbrüche, Leerzeichen und doppelte Namen; alle gleichnamigen Header treffen", () => {
  const headers = ["sku", "brand-groups", "brand-products", "brand-groups", "MICE_ROOM-products"];
  assert.deepEqual(matchColumnList(headers, " brand-groups, brand-products,\r\nbrand-groups\n MICE_ROOM-products \r,,"), {
    indices: [1, 2, 3, 4], missing: [], requestedCount: 3,
  });
  assert.deepEqual(headers, ["sku", "brand-groups", "brand-products", "brand-groups", "MICE_ROOM-products"]);
});

test("Spaltenliste: exakte Schreibweise statt Teilnamen, Regex oder Wildcards; leere Eingabe", () => {
  const headers = ["sku", "brand-groups", "RECOMMEND-products", " name "];
  assert.deepEqual(matchColumnList(headers, "brand, Brand-groups, RECOMMEND-products, *-groups, name, missing, missing"), {
    indices: [2],
    missing: ["brand", "Brand-groups", "*-groups", "name", "missing"],
    requestedCount: 6,
  });
  assert.deepEqual(matchColumnList(headers, " ,\r\n , \t"), {
    indices: [], missing: [], requestedCount: 0,
  });
});

test("36 Spalten aus Namensliste werden im CSV- und Excel-ZIP entfernt; andere Werte bleiben erhalten", async () => {
  await fixture(async (root, work) => {
    const names = [
      "brand", "contentLocation", "hasPart", "hasPOS", "manufacturer", "member",
      "memberOf", "MICE_ROOM", "performer", "RECOMMEND", "seller", "workLocation",
    ].flatMap((prefix) => ["groups", "products", "product_models"].map((suffix) => `${prefix}-${suffix}`));
    const headers = ["sku", ...names, "categories"];
    const data = ["001", ...names.map(() => "remove"), "sgbttt,sgbttt_aktivitaeten_erlebnisse"];
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([headers, data]), "Data");
    const source = join(root, "source.zip");
    await zipFixture(source, {
      "data.csv": `${headers.join(";")}\n${data.join(";")}\n`,
      "data.xlsx": XLSX.write(book, { type: "buffer", bookType: "xlsx" }),
    });
    const analysis = await analyze(source, work);
    const selection = analysis.tables.map((table) => {
      const matched = matchColumnList(table.headers, names.join(", "));
      assert.equal(matched.indices.length, 36);
      assert.deepEqual(matched.missing, []);
      const removed = new Set(matched.indices);
      return { tableId: table.id, columns: table.headers.map((_header, index) => index).filter((index) => !removed.has(index)) };
    });
    await prepare(source, work, selection);
    const target = join(root, "result.zip");
    await exportPrepared(source, work, target);
    const files = await archiveFiles(target);
    assert.equal(files.get("data.csv")!.toString(), "sku;categories\n001;sgbttt,sgbttt_aktivitaeten_erlebnisse\n");
    const output = XLSX.read(files.get("data.xlsx"), { type: "buffer" });
    assert.deepEqual(XLSX.utils.sheet_to_json(output.Sheets.Data!, { header: 1 }), [
      ["sku", "categories"], ["001", "sgbttt,sgbttt_aktivitaeten_erlebnisse"],
    ]);
  });
});

async function fixture(callback: (root: string, workspace: string) => Promise<void>): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), "cleaner-test-"));
  const workspace = join(root, "work");
  await mkdir(workspace);
  try { await callback(root, workspace); }
  finally { await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
}

async function zipFixture(path: string, files: Record<string, string | Buffer>): Promise<void> {
  const zip = new yazl.ZipFile();
  for (const [name, value] of Object.entries(files)) zip.addBuffer(Buffer.from(value), name);
  const completion = pipeline(zip.outputStream, createWriteStream(path));
  zip.end({ forceZip64Format: true, comment: "" });
  await completion;
}

async function archiveFiles(path: string): Promise<Map<string, Buffer>> {
  const source = await openArchive(path);
  const files = new Map<string, Buffer>();
  try {
    for (const entry of source.entries) {
      const input = await source.zip.openReadStreamPromise(entry);
      const chunks: Buffer[] = [];
      for await (const chunk of input) chunks.push(chunk as Buffer);
      files.set(entry.fileName, Buffer.concat(chunks));
    }
  } finally { source.zip.close(); }
  return files;
}

function selections(analysis: Analysis, columns?: number[]): Selection[] {
  return analysis.tables.map((table) => ({
    tableId: table.id,
    columns: columns ?? table.headers.map((_value, index) => index),
    csv: table.csv,
  }));
}

test("ZIP: Spalten filtern, mehrzeilige CSV erhalten und nur referenzierte Medien bytegleich kopieren", async () => {
  await fixture(async (root, work) => {
    const source = join(root, "source.zip");
    const image = Buffer.from([0, 7, 255, 18, 19, 20]);
    await zipFixture(source, {
      "nested/data.csv": 'sku;name;image;discard\r\n001;"Grüezi; ""Welt""\nZeile 2";files/Küche.jpg;files/remove.jpg\r\n',
      "files/Küche.jpg": image,
      "files/remove.jpg": "discard",
      "unreferenced.txt": "discard",
    });
    const analysis = await analyze(source, work);
    assert.equal(analysis.tables[0]!.csv!.delimiter, ";");
    const report = await prepare(source, work, selections(analysis, [0, 1, 2]));
    assert.equal(report.keptFiles, 1);
    assert.equal(report.removedFiles, 2);
    assert.equal(report.issueCount, 0);
    const target = join(root, "result.zip");
    await exportPrepared(source, work, target);
    const files = await archiveFiles(target);
    assert.deepEqual([...files.keys()].sort(), ["files/Küche.jpg", "nested/data.csv"]);
    assert.deepEqual(files.get("files/Küche.jpg"), image);
    assert.match(files.get("nested/data.csv")!.toString(), /^sku;name;image\r\n/);
    const rows: string[][] = [];
    for await (const row of csvRows(join(work, "filtered-0.csv"), analysis.tables[0]!.csv!)) rows.push(row);
    assert.deepEqual(rows[1], ["001", 'Grüezi; "Welt"\nZeile 2', "files/Küche.jpg"]);
    assert.equal((await archiveFiles(source)).size, 4);
  });
});

test("Beschädigte Medien werden gemeldet und nur ihre Zellreferenzen aus CSV und Excel entfernt", async () => {
  await fixture(async (root, work) => {
    const source = join(root, "source.zip");
    const mediaName = "files/broken.jpg";
    const crcName = "files/crc.jpg";
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
      ["id", "image"], ["excel-1", mediaName], ["excel-2", crcName], ["excel-3", "files/good.jpg"],
    ]), "Data");
    await zipFixture(source, {
      "data.csv": `id;image;other\n1;./${mediaName};keep\n2;${crcName};keep\n3;files/good.jpg;keep\n4;${mediaName};keep\n`,
      "data.xlsx": XLSX.write(book, { type: "buffer", bookType: "xlsx" }),
      [mediaName]: "image data".repeat(100),
      [crcName]: "different image",
      "files/good.jpg": "valid image",
    });
    const archive = await openArchive(source);
    const entry = archive.entries.find((candidate) => candidate.fileName === mediaName)!;
    archive.zip.close();
    const bytes = await readFile(source);
    const header = entry.relativeOffsetOfLocalHeader;
    const dataOffset = header + 30 + bytes.readUInt16LE(header + 26) + bytes.readUInt16LE(header + 28);
    bytes[dataOffset] = 0x07;
    const centralNameOffset = bytes.lastIndexOf(Buffer.from(crcName));
    const centralHeader = centralNameOffset - 46;
    assert.equal(bytes.readUInt32LE(centralHeader), 0x02014b50);
    bytes.writeUInt32LE(0, centralHeader + 16);
    await writeFile(source, bytes);

    const analysis = await analyze(source, work);
    const report = await prepare(source, work, selections(analysis));
    assert.deepEqual(report.damaged.map((item) => item.name).sort(), [mediaName, crcName]);
    assert.ok(report.damaged.every((item) => item.error.length > 0));
    assert.equal(report.keptFiles, 1);
    assert.equal(report.issueCount, 2);
    const result = join(root, "result.zip");
    await exportPrepared(source, work, result);
    const files = await archiveFiles(result);
    assert.deepEqual([...files.keys()].sort(), ["data.csv", "data.xlsx", "files/good.jpg"]);
    const rows: string[][] = [];
    for await (const row of csvRows(join(work, "filtered-0.csv"), analysis.tables[0]!.csv!)) rows.push(row);
    assert.deepEqual(rows, [
      ["id", "image", "other"], ["1", "", "keep"], ["2", "", "keep"],
      ["3", "files/good.jpg", "keep"], ["4", "", "keep"],
    ]);
    const output = XLSX.read(files.get("data.xlsx"), { type: "buffer" });
    assert.deepEqual(XLSX.utils.sheet_to_json(output.Sheets.Data!, { header: 1, defval: null }), [
      ["id", "image"], ["excel-1", ""], ["excel-2", ""], ["excel-3", "files/good.jpg"],
    ]);
    assert.equal(files.get("files/good.jpg")!.toString(), "valid image");
    assert.deepEqual(await readFile(source), bytes);

    const replacementSelections = analysis.tables.map((table) => ({
      tableId: table.id,
      columns: table.sourceName === "data.csv" ? [0, 2] : [0],
      csv: table.csv,
      replacements: table.sourceName === "data.csv" ? [{ column: 2, value: mediaName }] : [],
    }));
    const replacementReport = await prepare(source, work, replacementSelections);
    assert.deepEqual(replacementReport.damaged.map((item) => item.name), [mediaName]);
    const replacementTarget = join(root, "replacement.zip");
    await exportPrepared(source, work, replacementTarget);
    const replacementFiles = await archiveFiles(replacementTarget);
    assert.equal(replacementFiles.get("data.csv")!.toString(),
      'id;other\n1;""\n2;""\n3;""\n4;""\n');
  });
});

test("Medienreferenzen werden über mehrere Tabellen vereinigt; fehlende Pfade werden gemeldet", async () => {
  await fixture(async (root, work) => {
    const source = join(root, "source.zip");
    await zipFixture(source, {
      "a.csv": "id;image\n1;files/a.jpg\n2;files/missing.jpg\n",
      "b.csv": "id;image\n3;files/b.jpg\n4;https://example.test/remote.jpg\n",
      "files/a.jpg": "A", "files/b.jpg": "B",
    });
    const analysis = await analyze(source, work);
    const report = await prepare(source, work, selections(analysis));
    assert.equal(report.keptFiles, 2);
    assert.deepEqual(report.missing, ["files/missing.jpg"]);
    assert.equal(report.issueCount, 1);
  });
});

test("Unicode-normalisierte mehrdeutige Pfade werden nicht geraten", async () => {
  await fixture(async (root, work) => {
    const source = join(root, "source.zip");
    await zipFixture(source, {
      "a.csv": "id;image\n1;files/Küche.jpg\n",
      "files/Küche.jpg": "A",
      ["files/Ku\u0308che.jpg"]: "B",
    });
    const report = await prepare(source, work, selections(await analyze(source, work)));
    assert.equal(report.keptFiles, 0);
    assert.equal(report.ambiguous.length, 1);
  });
});

test("Windows-1252 braucht Bestätigung und bleibt nach Export erhalten", async () => {
  await fixture(async (root, work) => {
    const source = join(root, "source.csv");
    await writeFile(source, iconv.encode("id;name;unused\r\n001;Grüezi €;weg\r\n", "win1252"));
    let analysis = await analyze(source, work);
    assert.equal(analysis.tables[0]!.needsCsvConfirmation, true);
    await assert.rejects(prepare(source, work, selections(analysis)), /erneut analysieren/);
    analysis = await analyze(source, work, undefined, { "file-0": { encoding: "win1252", delimiter: ";" } });
    await prepare(source, work, selections(analysis, [0, 1]));
    const filtered = await readFile(join(work, "filtered-0.csv"));
    assert.deepEqual(filtered, iconv.encode("id;name\r\n001;Grüezi €\r\n", "win1252"));
  });
});

test("UTF-16LE-BOM und Tabulator werden erhalten", async () => {
  await fixture(async (root, work) => {
    const source = join(root, "source.csv");
    await writeFile(source, iconv.encode("id\tname\tunused\n001\tKüche\tweg\n", "utf16le", { addBOM: true }));
    const analysis = await analyze(source, work);
    assert.equal(analysis.tables[0]!.csv!.encoding, "utf16le");
    await prepare(source, work, selections(analysis, [0, 1]));
    const filtered = await readFile(join(work, "filtered-0.csv"));
    assert.equal(filtered.readUInt16LE(0), 0xfeff);
    assert.equal(iconv.decode(filtered, "utf16le"), "id\tname\n001\tKüche\n");
  });
});

test("Fehlerhafte UTF-8-Daten nach der Vorschau scheitern sichtbar statt Ersatzzeichen zu schreiben", async () => {
  await fixture(async (root, work) => {
    const source = join(root, "source.csv");
    const text = `id;name\n${"1;valid\n".repeat(12_000)}`;
    await writeFile(source, Buffer.concat([Buffer.from(text), Buffer.from([0x32, 0x3b, 0xff, 0x0a])]));
    const analysis = await analyze(source, work);
    await assert.rejects(prepare(source, work, selections(analysis)), /UTF-8/);
  });
});

test("XLS: mehrere Arbeitsblätter, Zellwerte und gespeicherte Formelergebnisse als XLSX", async () => {
  await fixture(async (root, work) => {
    const source = join(root, "source.xls");
    const workbook = XLSX.utils.book_new();
    const first = XLSX.utils.aoa_to_sheet([["id", "amount", "unused"], ["001", 7, "weg"]]);
    first["B2"] = { t: "n", v: 7, f: "3+4" };
    XLSX.utils.book_append_sheet(workbook, first, "A");
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([["name", "active"], ["Test", true]]), "B");
    await writeFile(source, XLSX.write(workbook, { type: "buffer", bookType: "biff8" }));
    const analysis = await analyze(source, work);
    assert.equal(analysis.tables.length, 2);
    await prepare(source, work, selections(analysis, [0, 1]));
    const target = join(root, "out.zip");
    await exportPrepared(source, work, target);
    const files = await archiveFiles(target);
    assert.deepEqual([...files.keys()], ["source.xlsx"]);
    const output = XLSX.read(files.get("source.xlsx"), { type: "buffer" });
    assert.deepEqual(output.SheetNames, ["A", "B"]);
    assert.equal(output.Sheets.A!["A2"].v, "001");
    assert.equal(output.Sheets.A!["B2"].v, 7);
    assert.equal(output.Sheets.A!["B2"].f, undefined);
    assert.equal(output.Sheets.B!["B2"].v, true);
    assert.equal(output.Sheets.A!["C1"], undefined);
  });
});

test("Excel-Formel ohne gespeichertes Ergebnis blockiert den Export", async () => {
  await fixture(async (root, work) => {
    const source = join(root, "source.xlsx");
    const workbook = XLSX.utils.book_new();
    const sheet = XLSX.utils.aoa_to_sheet([["formula"], [null]]);
    sheet["A2"] = { t: "n", f: "1+1" };
    sheet["!ref"] = "A1:A2";
    XLSX.utils.book_append_sheet(workbook, sheet, "A");
    await writeFile(source, XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }));
    const analysis = await analyze(source, work);
    await assert.rejects(prepare(source, work, selections(analysis)), /Formel ohne/);
  });
});

test("Leere Spaltenwahl, geänderte Quelle und unzulässige Pfade werden abgelehnt", async () => {
  await fixture(async (root, work) => {
    const source = join(root, "source.csv");
    await writeFile(source, "id;name\n1;Test\n");
    const analysis = await analyze(source, work);
    await assert.rejects(prepare(source, work, selections(analysis, [])), /Spaltenauswahl/);
    await writeFile(source, "id;name\n1;Changed\n");
    await assert.rejects(prepare(source, work, selections(analysis)), /verändert/);
    for (const name of ["../evil.csv", "x/../evil.csv", "C:/evil.csv", "/evil.csv", "x\\evil.csv"]) {
      assert.throws(() => validateArchivePath(name), /Archivpfad/);
    }
  });
});

test("Mehrdeutige falsche CSV-Erkennung meldet den Lesefehler und erlaubt manuelle Korrektur", async () => {
  await fixture(async (root, work) => {
    const source = join(root, "source.csv");
    await writeFile(source, "name;description,id\nTest,001\n");
    let analysis = await analyze(source, work);
    assert.ok(analysis.tables[0]!.csvError);
    assert.equal(analysis.tables[0]!.needsCsvConfirmation, true);
    await assert.rejects(prepare(source, work, selections(analysis)), /erneut analysieren/);
    analysis = await analyze(source, work, undefined, { "file-0": { encoding: "utf8", delimiter: "," } });
    assert.equal(analysis.tables[0]!.csvError, undefined);
    assert.deepEqual(analysis.tables[0]!.headers, ["name;description", "id"]);
    await prepare(source, work, selections(analysis));
  });
});

test("Doppelte CSV-Spaltennamen und leere Datensätze bleiben positionsgetreu", async () => {
  await fixture(async (root, work) => {
    const source = join(root, "source.csv");
    await writeFile(source, 'name;name;unused\n"";"";weg\nfirst;second;weg\n');
    const analysis = await analyze(source, work);
    await prepare(source, work, selections(analysis, [1]));
    const rows: string[][] = [];
    for await (const row of csvRows(join(work, "filtered-0.csv"), { encoding: "utf8", delimiter: ";" })) rows.push(row);
    assert.deepEqual(rows, [["name"], [""], ["second"]]);
  });
});

test("Excel-Blätter mit führenden leeren Spalten behalten die absoluten Spaltenpositionen", async () => {
  await fixture(async (root, work) => {
    const source = join(root, "source.xlsx");
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, {
      B1: { t: "s", v: "id" }, C1: { t: "s", v: "name" },
      B2: { t: "s", v: "001" }, C2: { t: "s", v: "Wert" },
      "!ref": "B1:C2",
    }, "Offset");
    await writeFile(source, XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }));
    const analysis = await analyze(source, work);
    assert.deepEqual(analysis.tables[0]!.headers, ["", "id", "name"]);
    await prepare(source, work, selections(analysis, [1, 2]));
    const result = XLSX.read(await readFile(join(work, "filtered-0.xlsx")), { type: "buffer" });
    assert.equal(result.Sheets.Offset!["A2"].v, "001");
    assert.equal(result.Sheets.Offset!["B2"].v, "Wert");
  });
});

test("Vorhandener kleiner PIM-Export: abgewählte Bildspalten entfernen zugehörige Medien", async (t) => {
  const source = resolve("input", "pim-export-heidiland-2.zip");
  try { await stat(source); }
  catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      t.skip("Lokales Beispiel ist in dieser Umgebung nicht vorhanden.");
      return;
    }
    throw error;
  }
  await fixture(async (root, work) => {
    const analysis = await analyze(source, work);
    const table = analysis.tables[0]!;
    const sku = table.headers.indexOf("sku");
    const image = table.headers.indexOf("image");
    assert.ok(sku >= 0 && image >= 0);
    const report = await prepare(source, work, selections(analysis, [sku, image]));
    assert.equal(report.keptFiles, 1);
    assert.equal(report.removedFiles, 5);
    assert.equal(report.issueCount, 0);
    const target = join(root, "out.zip");
    await exportPrepared(source, work, target);
    const files = await archiveFiles(target);
    assert.equal(files.size, 2);
    assert.ok([...files.keys()].some((name) => name.endsWith("Bild12.jpg")));
  });
});

  test("CSV-Ersatzwerte: alle Zeilen einschließlich leerer Zellen, wörtliche Kommata und Medien nach Ersetzung", async () => {
    await fixture(async (root, work) => {
      const source = join(root, "replace.zip");
      const value = 'sgbttt,sgbttt_aktivitaeten_erlebnisse\n"Text"';
      await zipFixture(source, {
        "data.csv": "id,categories,image,discard\n001,old,files/old.jpg,old\n002,,files/old.jpg,old\n",
        "files/old.jpg": "old",
        "files/new.jpg": "new",
      });
      const original = await readFile(source);
      const analysis = await analyze(source, work);
      const selection = selections(analysis, [0, 1, 2]);
      selection[0]!.replacements = [
        { column: 1, value }, { column: 2, value: "files/new.jpg" },
        { column: 3, value: "files/missing.jpg" },
      ];
      const report = await prepare(source, work, selection);
      assert.equal(report.keptFiles, 1);
      assert.equal(report.issueCount, 0);
      const target = join(root, "result.zip");
      await exportPrepared(source, work, target);
      const output = await archiveFiles(target);
      assert.deepEqual([...output.keys()].sort(), ["data.csv", "files/new.jpg"]);
      assert.match(output.get("data.csv")!.toString(), /"sgbttt,sgbttt_aktivitaeten_erlebnisse/);
      const rows: string[][] = [];
      for await (const row of csvRows(join(work, "filtered-0.csv"), analysis.tables[0]!.csv!)) rows.push(row);
      assert.deepEqual(rows, [
        ["id", "categories", "image"], ["001", value, "files/new.jpg"], ["002", value, "files/new.jpg"],
      ]);
      assert.deepEqual(await readFile(source), original);
      selection[0]!.replacements = [{ column: 1, value: "" }];
      await prepare(source, work, selection);
      const cleared: string[][] = [];
      for await (const row of csvRows(join(work, "filtered-0.csv"), analysis.tables[0]!.csv!)) cleared.push(row);
      assert.equal(cleared[1]![1], "");
      delete selection[0]!.replacements;
      await prepare(source, work, selection);
      const restored: string[][] = [];
      for await (const row of csvRows(join(work, "filtered-0.csv"), analysis.tables[0]!.csv!)) restored.push(row);
      assert.equal(restored[1]![1], "old");
    });
  });

  test("Excel-Ersatzwerte sind blattbezogener Text und überschreiben auch leere, Formel- und Fehlerzellen", async () => {
    await fixture(async (root, work) => {
      const source = join(root, "source.xlsx");
      const workbook = XLSX.utils.book_new();
      const first = XLSX.utils.aoa_to_sheet([
        ["id", "categories", "image"],
        ["001", "old", "files/old.jpg"], ["002", null, null], ["003", null, null],
      ]);
      first.B2 = { t: "n", f: "1+1" };
      first.B4 = { t: "e", v: 7 };
      XLSX.utils.book_append_sheet(workbook, first, "A");
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
        ["id", "categories"], ["004", "unchanged"],
      ]), "B");
      await writeFile(source, XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }));
      const analysis = await analyze(source, work);
      const selection = selections(analysis);
      const value = "sgbttt,sgbttt_aktivitaeten_erlebnisse";
      selection[0]!.replacements = [{ column: 1, value }, { column: 2, value: "" }];
      const report = await prepare(source, work, selection);
      assert.equal(report.issueCount, 0);
      const output = XLSX.read(await readFile(join(work, "filtered-0.xlsx")), { type: "buffer" });
      for (const address of ["B2", "B3", "B4"]) {
        assert.equal(output.Sheets.A![address].v, value);
        assert.equal(output.Sheets.A![address].t, "s");
        assert.equal(output.Sheets.A![address].f, undefined);
      }
      assert.equal(output.Sheets.A!.B1.v, "categories");
      assert.equal(output.Sheets.B!.B2.v, "unchanged");
      selection[0]!.replacements = [{ column: 1, value: "=1+1" }];
      await prepare(source, work, selection);
      const literal = XLSX.read(await readFile(join(work, "filtered-0.xlsx")), { type: "buffer" });
      assert.equal(literal.Sheets.A!.B2.v, "=1+1");
      assert.equal(literal.Sheets.A!.B2.f, undefined);
    });
  });

  test("Ungültige, doppelte und nicht darstellbare Ersatzregeln werden sichtbar abgelehnt", async () => {
    await fixture(async (root, work) => {
      const source = join(root, "source.csv");
      await writeFile(source, iconv.encode("id;categories\n001;Grüezi\n", "win1252"));
      const analysis = await analyze(source, work, undefined, { "file-0": { encoding: "win1252", delimiter: ";" } });
      const selection = selections(analysis);
      for (const replacements of [
        [{ column: -1, value: "a" }], [{ column: 2, value: "a" }],
        [{ column: 1, value: "a" }, { column: 1, value: "b" }],
      ]) {
        selection[0]!.replacements = replacements;
        await assert.rejects(prepare(source, work, selection), /Ersatzregeln/);
      }
      const malformed: unknown[] = [null, {}, [{ column: 1, value: 42 }], [null]];
      for (const replacements of malformed) {
        const request = JSON.parse(JSON.stringify([{ ...selection[0], replacements }]));
        await assert.rejects(prepare(source, work, request), /Ersatzregeln/);
      }
      selection[0]!.replacements = [{ column: 1, value: "🌍" }];
      await assert.rejects(prepare(source, work, selection), /nicht verlustfrei darstellbar/);
    });
  });
