import { createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { Transform, Writable, type TransformCallback } from "node:stream";
import { crc32 } from "node:zlib";
import * as yauzl from "yauzl";
import * as yazl from "yazl";
import type { Progress } from "../shared/contracts.ts";

export function normalizeReference(value: string): string {
  return value.trim().replaceAll("\\", "/").replace(/^(\.\/)+/, "").normalize("NFC");
}

export function validateArchivePath(name: string): void {
  if (
    !name || name.includes("\0") || name.includes("\\") ||
    name.startsWith("/") || /^[a-z]:/i.test(name) ||
    name.split("/").some((part) => part === ".." || part === ".")
  ) {
    throw new Error(`Unzulässiger Archivpfad: ${name}`);
  }
}

export async function openArchive(path: string): Promise<{
  zip: yauzl.ZipFile;
  entries: yauzl.Entry[];
}> {
  const zip = await yauzl.openPromise(path, {
    lazyEntries: true,
    autoClose: false,
    strictFileNames: true,
    validateEntrySizes: true,
  });
  const entries: yauzl.Entry[] = [];
  const names = new Set<string>();
  try {
    for await (const entry of zip.eachEntry()) {
      validateArchivePath(entry.fileName);
      if (names.has(entry.fileName)) {
        throw new Error(`Doppelter Archivpfad: ${entry.fileName}`);
      }
      names.add(entry.fileName);
      if (entry.isEncrypted()) throw new Error(`Verschlüsselter Eintrag: ${entry.fileName}`);
      if (!entry.fileName.endsWith("/") && !entry.canDecodeFileData()) {
        throw new Error(`Nicht unterstützte ZIP-Kompression: ${entry.fileName}`);
      }
      if (!entry.fileName.endsWith("/")) entries.push(entry);
      if (names.size > 200_000) throw new Error("Mehr als 200.000 Archiveinträge werden nicht unterstützt.");
    }
    return { zip, entries };
  } catch (error) {
    zip.close();
    throw error;
  }
}

class CrcError extends Error {}

class CrcCheck extends Transform {
  private checksum = 0;
  private readonly entry: yauzl.Entry;
  constructor(entry: yauzl.Entry) {
    super();
    this.entry = entry;
  }
  override _transform(chunk: Buffer, _encoding: BufferEncoding, callback: TransformCallback): void {
    this.checksum = crc32(chunk, this.checksum);
    callback(null, chunk);
  }
  override _flush(callback: TransformCallback): void {
    callback(this.checksum === this.entry.crc32
      ? null
      : new CrcError(`CRC-Prüfung fehlgeschlagen: ${this.entry.fileName}`));
  }
}

export async function extractEntry(zip: yauzl.ZipFile, entry: yauzl.Entry, destination: string): Promise<void> {
  const input = await zip.openReadStreamPromise(entry);
  await pipeline(input, new CrcCheck(entry), createWriteStream(destination, { flags: "wx" }));
}

export interface OutputTable {
  path: string;
  archiveName: string;
}

export async function inspectMedia(
  sourcePath: string,
  mediaNames: string[],
  progress: (value: Progress) => void,
): Promise<{ name: string; error: string }[]> {
  const source = await openArchive(sourcePath);
  const entries = new Map(source.entries.map((entry) => [entry.fileName, entry]));
  const total = mediaNames.reduce((sum, name) => sum + (entries.get(name)?.uncompressedSize ?? 0), 0);
  const damaged: { name: string; error: string }[] = [];
  let completed = 0;
  let lastUpdate = 0;
  try {
    for (const name of mediaNames) {
      const entry = entries.get(name);
      if (!entry) throw new Error(`Quelldatei nicht mehr vorhanden: ${name}`);
      progress({ phase: "prepare", detail: `Medium prüfen: ${name}`, completed, total });
      try {
        const input = await source.zip.openReadStreamPromise(entry);
        await pipeline(input, new CrcCheck(entry), new Writable({
          write(chunk: Buffer, _encoding, callback) {
            completed += chunk.length;
            if (Date.now() - lastUpdate > 150) {
              lastUpdate = Date.now();
              progress({ phase: "prepare", detail: `Medium prüfen: ${name}`, completed, total });
            }
            callback();
          },
        }));
      } catch (error) {
        const code = error instanceof Error && "code" in error ? error.code : undefined;
        const message = error instanceof Error ? error.message : String(error);
        if (!(error instanceof CrcError) && code !== "Z_DATA_ERROR" && code !== "Z_BUF_ERROR" &&
          !/^(?:not enough bytes in the stream|too many bytes in the stream|invalid local file header signature|unexpected EOF)/.test(message)) {
          throw error;
        }
        damaged.push({ name, error: message });
      }
    }
    return damaged;
  } finally {
    source.zip.close();
  }
}

export async function writeArchive(
  sourcePath: string | null,
  tables: OutputTable[],
  mediaNames: string[],
  partialPath: string,
  progress: (value: Progress) => void,
): Promise<void> {
  const source = sourcePath ? await openArchive(sourcePath) : null;
  const output = new yazl.ZipFile();
  const target = createWriteStream(partialPath, { flags: "wx" });
  const entries = new Map(source?.entries.map((entry) => [entry.fileName, entry]));
  const total = mediaNames.reduce((sum, name) => sum + (entries.get(name)?.uncompressedSize ?? 0), 0);
  let completed = 0;
  let lastUpdate = 0;
  const failOutput = (error: Error): void => { target.destroy(error); };
  output.on("error", failOutput);
  source?.zip.on("error", failOutput);
  const completion = pipeline(output.outputStream, target);
  // Attach rejection handling before registering lazy streams.
  const settled = completion.then(() => null, (error: unknown) => error);
  try {
    const seen = new Set<string>();
    for (const table of tables) {
      validateArchivePath(table.archiveName);
      if (seen.has(table.archiveName)) throw new Error(`Doppelter Ausgabepfad: ${table.archiveName}`);
      seen.add(table.archiveName);
      output.addFile(table.path, table.archiveName);
    }
    for (const name of mediaNames) {
      const entry = entries.get(name);
      if (!source || !entry) throw new Error(`Quelldatei nicht mehr vorhanden: ${name}`);
      if (seen.has(name)) throw new Error(`Doppelter Ausgabepfad: ${name}`);
      seen.add(name);
      output.addReadStreamLazy(name, {
        size: entry.uncompressedSize,
        compress: false,
        forceZip64Format: true,
        mtime: entry.getLastModDate(),
      }, (callback) => {
        const failMedia = (error: Error): void => {
          failOutput(new Error(`Medieneintrag konnte nicht gelesen werden: ${name}. Originalarchiv prüfen oder erneut exportieren. Ursache: ${error.message}`, { cause: error }));
        };
        source.zip.openReadStream(entry, (error, input) => {
          if (error) {
            failMedia(error);
            return;
          }
          const checked = new CrcCheck(entry);
          input.on("error", (streamError) => checked.destroy(streamError));
          checked.on("error", failMedia);
          checked.on("data", (chunk: Buffer) => {
            completed += chunk.length;
            if (Date.now() - lastUpdate > 150) {
              lastUpdate = Date.now();
              progress({ phase: "export", detail: name, completed, total });
            }
          });
          const close = (): void => { input.destroy(); checked.destroy(); };
          target.once("close", close);
          checked.once("end", () => target.removeListener("close", close));
          callback(null, input.pipe(checked));
        });
      });
    }
    output.end({ forceZip64Format: true, comment: "" });
    const error = await settled;
    if (error) throw error;
    progress({ phase: "export", detail: "Archiv vollständig geschrieben", completed: total, total });
  } catch (error) {
    target.destroy();
    await settled;
    throw error;
  } finally {
    source?.zip.close();
  }
}
