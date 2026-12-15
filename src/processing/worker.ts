import { parentPort, workerData } from "node:worker_threads";
import { analyze, prepare, exportPrepared } from "./jobs.ts";
import type { Progress, WorkerMessage, WorkerRequest, WorkerResult } from "../shared/contracts.ts";

const port = parentPort;
if (!port) throw new Error("Verarbeitungs-Worker benötigt einen übergeordneten Prozess.");
const request: WorkerRequest = workerData;
const send = (message: WorkerMessage): void => port.postMessage(message);
const progress = (value: Progress): void => send({ kind: "progress", progress: value });

async function run(): Promise<WorkerResult> {
  if (request.kind === "analyze") {
    return { kind: "analysis", analysis: await analyze(request.sourcePath, request.workspace, progress, request.csvOverrides) };
  }
  if (request.kind === "prepare") {
    return { kind: "prepared", report: await prepare(request.sourcePath, request.workspace, request.selections, progress) };
  }
  await exportPrepared(request.sourcePath, request.workspace, request.partialPath, progress);
  return { kind: "exported" };
}

run().then(
  (result) => { send({ kind: "result", result }); port.close(); },
  (error: unknown) => {
    send({ kind: "error", message: error instanceof Error ? error.message : String(error) });
    port.close();
  },
);
