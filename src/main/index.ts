import { app, BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent } from "electron";
import { Worker } from "node:worker_threads";
import { mkdtemp, rm, rename, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import type {
  ActionResult, CsvOptions, Selection, WorkerMessage, WorkerRequest, WorkerResult,
} from "../shared/contracts.ts";

let window: BrowserWindow | null = null;
let workspace: string | null = null;
let sourcePath: string | null = null;
let partialPath: string | null = null;
let activeWorker: Worker | null = null;
let busy = false;
let prepared = false;
let cancelled = false;
let quitting = false;

class CancelledError extends Error {
  constructor() { super("Vorgang abgebrochen."); }
}

function assertSender(event: IpcMainInvokeEvent): void {
  if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) {
    throw new Error("Unzulässiger App-Aufruf.");
  }
}

async function action<T>(event: IpcMainInvokeEvent, callback: () => Promise<T>): Promise<ActionResult<T>> {
  assertSender(event);
  if (busy) return { ok: false, error: "Ein Vorgang läuft bereits." };
  busy = true;
  cancelled = false;
  try { return { ok: true, value: await callback() }; }
  catch (error) {
    console.error(error);
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      cancelled: error instanceof CancelledError,
    };
  } finally { busy = false; }
}

function runWorker(request: WorkerRequest): Promise<WorkerResult> {
  if (cancelled) throw new CancelledError();
  return new Promise((resolveResult, reject) => {
    const worker = new Worker(join(__dirname, "worker.cjs"), { workerData: request });
    activeWorker = worker;
    let result: WorkerResult | undefined;
    let failure: Error | undefined;
    worker.on("message", (message: WorkerMessage) => {
      if (message.kind === "progress") {
        if (window && !window.isDestroyed()) window.webContents.send("cleaner:progress", message.progress);
      } else if (message.kind === "result") result = message.result;
      else failure = new Error(message.message);
    });
    worker.on("error", (error) => { failure = error; });
    worker.on("exit", (code) => {
      if (activeWorker === worker) activeWorker = null;
      if (cancelled) reject(new CancelledError());
      else if (failure) reject(failure);
      else if (code !== 0 || !result) reject(new Error(`Verarbeitung unerwartet beendet (Code ${code}).`));
      else resolveResult(result);
    });
  });
}

function session(): { workspace: string; sourcePath: string } {
  if (!workspace || !sourcePath) throw new Error("Bitte zuerst eine Quelldatei öffnen.");
  return { workspace, sourcePath };
}

async function removeWorkspace(): Promise<void> {
  if (workspace) {
    await rm(workspace, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    workspace = null;
  }
  sourcePath = null;
  prepared = false;
}

function registerHandlers(): void {
  ipcMain.handle("cleaner:open", (event) => action(event, async () => {
    const chosen = await dialog.showOpenDialog(window!, {
      title: "Import-Datei öffnen",
      properties: ["openFile"],
      filters: [{ name: "Import-Dateien", extensions: ["zip", "csv", "xlsx", "xls"] }],
    });
    if (chosen.canceled || !chosen.filePaths[0]) return null;
    if (cancelled) throw new CancelledError();
    await removeWorkspace();
    workspace = await mkdtemp(join(tmpdir(), "import-file-cleaner-"));
    sourcePath = chosen.filePaths[0];
    try {
      const result = await runWorker({ kind: "analyze", ...session() });
      if (result.kind !== "analysis") throw new Error("Ungültiges Analyseergebnis.");
      return result.analysis;
    } catch (error) {
      await removeWorkspace();
      throw error;
    }
  }));
  ipcMain.handle("cleaner:reanalyze", (event, overrides: Record<string, CsvOptions>) => action(event, async () => {
    prepared = false;
    if (!overrides || typeof overrides !== "object" || Array.isArray(overrides)) {
      throw new Error("CSV-Einstellungen fehlen.");
    }
    const result = await runWorker({ kind: "analyze", ...session(), csvOverrides: overrides });
    if (result.kind !== "analysis") throw new Error("Ungültiges Analyseergebnis.");
    return result.analysis;
  }));
  ipcMain.handle("cleaner:prepare", (event, selections: Selection[]) => action(event, async () => {
    prepared = false;
    const result = await runWorker({ kind: "prepare", ...session(), selections });
    if (result.kind !== "prepared") throw new Error("Ungültiges Prüfergebnis.");
    prepared = true;
    return result.report;
  }));
  ipcMain.handle("cleaner:save", (event) => action(event, async () => {
    const current = session();
    if (!prepared) throw new Error("Bitte zuerst die aktuelle Spaltenauswahl prüfen.");
    const chosen = await dialog.showSaveDialog(window!, {
      title: "Bereinigtes ZIP speichern",
      defaultPath: `${basename(current.sourcePath).replace(/\.[^.]+$/, "")}-cleaned.zip`,
      filters: [{ name: "ZIP-Archiv", extensions: ["zip"] }],
      properties: ["showOverwriteConfirmation", "createDirectory"],
    });
    if (chosen.canceled || !chosen.filePath) return null;
    if (cancelled) throw new CancelledError();
    const target = chosen.filePath.toLowerCase().endsWith(".zip") ? chosen.filePath : `${chosen.filePath}.zip`;
    if (resolve(target).toLowerCase() === resolve(current.sourcePath).toLowerCase()) {
      throw new Error("Die Originaldatei darf nicht überschrieben werden.");
    }
    const original = await stat(current.sourcePath);
    let targetExists = false;
    try {
      const existing = await stat(target);
      if (existing.dev === original.dev && existing.ino === original.ino) {
        throw new Error("Das Ausgabeziel verweist auf die Originaldatei.");
      }
      targetExists = true;
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
    }
    if (targetExists) {
      const confirmation = await dialog.showMessageBox(window!, {
        type: "warning",
        title: "Vorhandene Datei ersetzen?",
        message: "Die folgende Ausgabedatei existiert bereits.",
        detail: target,
        buttons: ["Abbrechen", "Datei ersetzen"],
        defaultId: 0, cancelId: 0,
      });
      if (confirmation.response !== 1) return null;
    }
    partialPath = `${target}.${randomUUID()}.partial`;
    try {
      await runWorker({ kind: "export", ...current, partialPath });
      if (cancelled) throw new CancelledError();
      await rename(partialPath, target);
      return target;
    } finally {
      await rm(partialPath, { force: true, maxRetries: 5, retryDelay: 200 });
      partialPath = null;
    }
  }));
  ipcMain.handle("cleaner:cancel", async (event): Promise<ActionResult<void>> => {
    assertSender(event);
    try {
      cancelled = true;
      await activeWorker?.terminate();
      return { ok: true, value: undefined };
    } catch (error) {
      console.error(error);
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });
}

function createWindow(): void {
  window = new BrowserWindow({
    width: 1280, height: 900, minWidth: 980, minHeight: 680,
    backgroundColor: "#f4f6fb",
    title: "Import File Cleaner",
    webPreferences: {
      preload: join(__dirname, "preload.cjs"),
      contextIsolation: true, sandbox: true, nodeIntegration: false,
    },
  });
  window.setMenuBarVisibility(false);
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  window.loadFile(join(__dirname, "index.html")).catch((error: unknown) => {
    dialog.showErrorBox("Oberfläche konnte nicht geladen werden", String(error));
    app.quit();
  });
}

app.whenReady().then(() => { registerHandlers(); createWindow(); }).catch((error: unknown) => {
  dialog.showErrorBox("App konnte nicht gestartet werden", String(error));
  app.quit();
});
app.on("window-all-closed", () => app.quit());
app.on("before-quit", (event) => {
  if (quitting) return;
  event.preventDefault();
  quitting = true;
  cancelled = true;
  (async () => {
    await activeWorker?.terminate();
    if (partialPath) await rm(partialPath, { force: true, maxRetries: 5, retryDelay: 200 });
    await removeWorkspace();
  })().catch((error: unknown) => {
    dialog.showErrorBox("Temporäre Dateien konnten nicht entfernt werden", String(error));
  }).finally(() => app.quit());
});
