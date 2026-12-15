import { test } from "node:test";
import assert from "node:assert/strict";
import { Worker } from "node:worker_threads";
import { createWriteStream } from "node:fs";
import { mkdtemp, mkdir, writeFile, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import * as yazl from "yazl";
import { openArchive } from "../src/processing/archive.ts";
import type { WorkerMessage, WorkerRequest, WorkerResult } from "../src/shared/contracts.ts";

function run(request: WorkerRequest): Promise<WorkerResult> {
  return new Promise((resolveResult, reject) => {
    const worker = new Worker(resolve("dist", "worker.cjs"), { workerData: request });
    let result: WorkerResult | undefined;
    let failure: Error | undefined;
    worker.on("message", (message: WorkerMessage) => {
      if (message.kind === "result") result = message.result;
      else if (message.kind === "error") failure = new Error(message.message);
    });

    worker.on("error", (error) => { failure = error; });
    worker.on("exit", (code) => {
      if (failure) reject(failure);
      else if (code !== 0 || !result) reject(new Error(`Worker ohne Ergebnis: ${code}`));
      else resolveResult(result);
    });
  });
}

test("Gebauter CommonJS-Worker: Analyse, Filterung und Export über echte Nachrichtengrenzen", async () => {
  const root = await mkdtemp(join(tmpdir(), "cleaner-worker-test-"));
  const workspace = join(root, "work");
  const sourcePath = join(root, "source.csv");
  const partialPath = join(root, "out.zip");
  await mkdir(workspace);
  try {
    await writeFile(sourcePath, "id;name-ecommerce;discard\n001;Worker;weg\n");
    const analysis = await run({ kind: "analyze", sourcePath, workspace });
    assert.equal(analysis.kind, "analysis");
    if (analysis.kind !== "analysis") throw new Error("Falscher Ergebnistyp");
    assert.deepEqual(analysis.analysis.tables[0]!.headers, ["id", "name-ecommerce", "discard"]);
    const prepared = await run({
      kind: "prepare", sourcePath, workspace,
      selections: [{
        tableId: analysis.analysis.tables[0]!.id, columns: [0, 1],
        replacements: [{ column: 1, value: "sgbttt,sgbttt_aktivitaeten_erlebnisse" }],
        headerReplacement: "sgbttt",
      }],
    });

    assert.equal(prepared.kind, "prepared");
    assert.equal(await readFile(join(workspace, "filtered-0.csv"), "utf8"),
      "id;name-sgbttt\n001;sgbttt,sgbttt_aktivitaeten_erlebnisse\n");
    const exported = await run({ kind: "export", sourcePath, workspace, partialPath });
    assert.equal(exported.kind, "exported");
    assert.ok((await stat(partialPath)).size > 0);
    await assert.rejects(run({
      kind: "prepare", sourcePath, workspace,
      selections: [{ tableId: analysis.analysis.tables[0]!.id, columns: [] }],
    }), /Spaltenauswahl/);
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

test("Worker meldet beschädigte Medien und exportiert das ZIP ohne deren Referenzen", async () => {
  const root = await mkdtemp(join(tmpdir(), "cleaner-worker-test-"));
  const workspace = join(root, "work");
  const sourcePath = join(root, "source.zip");
  const partialPath = join(root, "out.zip");
  await mkdir(workspace);
  try {
    const zip = new yazl.ZipFile();
    zip.addBuffer(Buffer.from("id;image\n1;files/broken.jpg\n"), "data.csv");
    zip.addBuffer(Buffer.from("image data".repeat(100)), "files/broken.jpg");
    const completion = pipeline(zip.outputStream, createWriteStream(sourcePath));
    zip.end();
    await completion;
    const archive = await openArchive(sourcePath);
    const entry = archive.entries.find((item) => item.fileName === "files/broken.jpg")!;
    archive.zip.close();
    const bytes = await readFile(sourcePath);
    const header = entry.relativeOffsetOfLocalHeader;
    bytes[header + 30 + bytes.readUInt16LE(header + 26) + bytes.readUInt16LE(header + 28)] = 0x07;
    await writeFile(sourcePath, bytes);

    const analysis = await run({ kind: "analyze", sourcePath, workspace });
    assert.equal(analysis.kind, "analysis");
    if (analysis.kind !== "analysis") throw new Error("Falscher Ergebnistyp");
    const prepared = await run({
      kind: "prepare", sourcePath, workspace,
      selections: [{ tableId: analysis.analysis.tables[0]!.id, columns: [0, 1] }],
    });
    assert.equal(prepared.kind, "prepared");
    if (prepared.kind !== "prepared") throw new Error("Falscher Ergebnistyp");
    assert.deepEqual(prepared.report.damaged.map((item) => item.name), ["files/broken.jpg"]);
    assert.equal((await run({ kind: "export", sourcePath, workspace, partialPath })).kind, "exported");
    const result = await openArchive(partialPath);
    try { assert.deepEqual(result.entries.map((item) => item.fileName), ["data.csv"]); }
    finally { result.zip.close(); }
    assert.equal(await readFile(join(workspace, "filtered-0.csv"), "utf8"), 'id;image\n1;""\n');
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
