import assert from "node:assert/strict";
import { createWriteStream } from "node:fs";
import { mkdtemp, mkdir, stat, rm, open } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createHash, randomBytes } from "node:crypto";
import * as yazl from "yazl";
import { analyze, prepare, exportPrepared } from "../src/processing/jobs.ts";
import { openArchive } from "../src/processing/archive.ts";

const root = await mkdtemp(join(tmpdir(), "cleaner-large-test-"));
const work = join(root, "work");
const source = join(root, "over-2gb.zip");
const target = join(root, "cleaned.zip");
const mediaSize = 2 ** 31 + 17 * 1024 ** 2;
const sourceHash = createHash("sha256");
const started = Date.now();
await mkdir(work);
console.log("Großtest: echte Ein- und Ausgabe > 2 GiB; temporärer Platzbedarf ca. 4,1 GiB.");
console.log(`Temporärer Testordner: ${root}`);
try {
  const chunk = randomBytes(4 * 1024 ** 2);
  async function* media(): AsyncGenerator<Buffer> {
    let remaining = mediaSize;
    while (remaining > 0) {
      const part = chunk.subarray(0, Math.min(remaining, chunk.length));
      sourceHash.update(part);
      remaining -= part.length;
      yield part;
    }
  }
  const zip = new yazl.ZipFile();
  zip.addBuffer(Buffer.from("id;image;unused\n001;files/large.bin;discard\n"), "data.csv");
  zip.addReadStream(Readable.from(media()), "files/large.bin", { compress: false, size: mediaSize, forceZip64Format: true });
  const written = pipeline(zip.outputStream, createWriteStream(source));
  zip.end({ forceZip64Format: true, comment: "" });
  await written;
  const analysis = await analyze(source, work);
  const report = await prepare(source, work, [{ tableId: analysis.tables[0]!.id, columns: [0, 1] }]);
  assert.equal(report.keptFiles, 1);
  assert.equal(report.keptBytes, mediaSize);
  await exportPrepared(source, work, target);
  const inputBytes = (await stat(source)).size;
  const outputBytes = (await stat(target)).size;
  assert.ok(inputBytes > 2 ** 31 && outputBytes > 2 ** 31);
  const archive = await openArchive(target);
  const outputHash = createHash("sha256");
  try {
    const entry = archive.entries.find((candidate) => candidate.fileName === "files/large.bin")!;
    assert.equal(entry.uncompressedSize, mediaSize);
    for await (const data of await archive.zip.openReadStreamPromise(entry)) outputHash.update(data);
  } finally { archive.zip.close(); }
  assert.equal(outputHash.digest("hex"), sourceHash.digest("hex"));
  const handle = await open(target, "r");
  try {
    const tail = Buffer.alloc(256);
    await handle.read(tail, 0, tail.length, outputBytes - tail.length);
    assert.ok(tail.includes(Buffer.from([0x50, 0x4b, 0x06, 0x06])), "ZIP64-Endeintrag fehlt");
  } finally { await handle.close(); }
  const peakMiB = process.resourceUsage().maxRSS / 1024;
  assert.ok(peakMiB < 512, `Spitzen-RAM ${peakMiB.toFixed(1)} MiB überschreitet 512 MiB`);
  console.log(JSON.stringify({
    inputBytes, outputBytes, mediaSize, peakRssMiB: Number(peakMiB.toFixed(1)),
    elapsedSeconds: Number(((Date.now() - started) / 1000).toFixed(1)),
    sha256Identical: true, zip64: true,
  }, null, 2));
} finally {
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
