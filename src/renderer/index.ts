import type {
  ActionResult, Analysis, CsvEncoding, CsvOptions, DesktopApi, ReferenceReport, Selection, TableInfo,
} from "../shared/contracts.ts";
import { matchColumnList } from "./column-list.ts";
import { renameHeader, headerReplacementError, headerConflicts } from "../shared/header-renaming.ts";

declare global { interface Window { cleaner: DesktopApi } }

function element<T extends HTMLElement>(id: string): T {
  const found = document.querySelector<T>(`#${id}`);
  if (!found) throw new Error(`Oberflächenelement fehlt: ${id}`);
  return found;
}

const openButton = element<HTMLButtonElement>("open");
const tableSelect = element<HTMLSelectElement>("table");
const search = element<HTMLInputElement>("search");
const encoding = element<HTMLSelectElement>("encoding");
const delimiter = element<HTMLSelectElement>("delimiter");
const applyCsv = element<HTMLButtonElement>("reanalyze");
const prepareButton = element<HTMLButtonElement>("prepare");
const saveButton = element<HTMLButtonElement>("save");
const cancelButton = element<HTMLButtonElement>("cancel");
const acceptIssues = element<HTMLInputElement>("accept-issues");
const progress = element<HTMLProgressElement>("progress");
const replacementColumn = element<HTMLSelectElement>("replacement-column");
const replacementValue = element<HTMLTextAreaElement>("replacement-value");
const applyReplacement = element<HTMLButtonElement>("replacement-apply");
const removeReplacement = element<HTMLButtonElement>("replacement-remove");
const columnList = element<HTMLTextAreaElement>("column-list");
const columnListResult = element("column-list-result");
const headerReplacementInput = element<HTMLInputElement>("header-replacement");
let analysis: Analysis | null = null;
let report: ReferenceReport | null = null;
let working = false;
let csvDirty = false;
let replacementDirty = false;
let headerReplacementDirty = false;
const choices = new Map<string, Set<number>>();
const replacements = new Map<string, Map<number, string>>();
const headerReplacements = new Map<string, string>();
const overrides: Record<string, CsvOptions> = {};

const bytes = (value: number): string => {
  if (value >= 1024 ** 3) return `${(value / 1024 ** 3).toFixed(2)} GiB`;
  if (value >= 1024 ** 2) return `${(value / 1024 ** 2).toFixed(1)} MiB`;
  return `${(value / 1024).toFixed(1)} KiB`;
};

function status(message: string, error = false): void {
  element("status").textContent = message;
  element("status").parentElement?.classList.toggle("error", error);
}

function currentTable(): TableInfo | undefined {
  return analysis?.tables.find((table) => table.id === tableSelect.value);
}

function displayedHeaders(table: TableInfo): string[] {
  return table.headers.map((header) => renameHeader(header, headerReplacements.get(table.id)));
}

function updateButtons(): void {
  document.querySelectorAll<HTMLButtonElement | HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
    "#workspace button, #workspace input, #workspace select, #workspace textarea",
  ).forEach((control) => { control.disabled = working; });
  applyReplacement.disabled = working || replacementColumn.value === "";
  removeReplacement.disabled = working || replacementColumn.value === "" ||
    !replacements.get(tableSelect.value)?.has(Number(replacementColumn.value));
  const conflicts = (analysis?.tables ?? []).flatMap((table) => {
    const names = headerConflicts(table.headers, choices.get(table.id) ?? [], headerReplacements.get(table.id));
    return names.length ? [`${table.sourceName}${table.sheetName ? ` / ${table.sheetName}` : ""}: ${names.join(", ")}`] : [];
  });
  element("header-conflicts").textContent = `Neue gleichnamige Exportspalten – bitte Regel ändern oder betroffene Spalten abwählen:\n${conflicts.join("\n")}`;
  element("header-conflicts").hidden = !conflicts.length;
  const headerRule = headerReplacements.get(tableSelect.value);
  element<HTMLButtonElement>("header-reset").disabled = working || (headerRule === undefined && !headerReplacementDirty);
  element("header-state").textContent = headerReplacementDirty
    ? "Noch nicht angewendet. Bitte Umbenennung anwenden oder zurücksetzen."
    : headerRule === undefined ? "Keine Umbenennung aktiv."
      : `Aktive Umbenennung: -ecommerce → -${headerRule}. Die Originalnamen bleiben zum Zurücksetzen erhalten.`;
  openButton.disabled = working;
  prepareButton.disabled = working || !analysis || csvDirty || replacementDirty || headerReplacementDirty ||
    conflicts.length > 0 || analysis.tables.some((table) =>
    table.needsCsvConfirmation || (table.headers.length > 0 && !choices.get(table.id)?.size));
  saveButton.disabled = working || !report || csvDirty || replacementDirty || headerReplacementDirty ||
    conflicts.length > 0 || (report.issueCount > 0 && !acceptIssues.checked);
  acceptIssues.disabled = working;
  cancelButton.hidden = !working;
  progress.hidden = !working;
}

function invalidate(): void {
  report = null;
  element("report").hidden = true;
  element("issue-confirmation").hidden = true;
  acceptIssues.checked = false;
  updateButtons();
}

function reset(): void {
  analysis = null;
  choices.clear();
  replacements.clear();
  headerReplacements.clear();
  headerReplacementDirty = false;
  replacementDirty = false;
  for (const key of Object.keys(overrides)) delete overrides[key];
  csvDirty = false;
  invalidate();
  element("workspace").hidden = true;
  element("export-section").hidden = true;
  element("source-name").textContent = "ZIP, CSV oder Excel auswählen. Deine Originaldatei bleibt unverändert.";
}

async function perform<T>(message: string, callback: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  working = true;
  status(message);
  progress.removeAttribute("value");
  updateButtons();
  try {
    const result = await callback();
    if (!result.ok) status(result.error, !result.cancelled);
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    status(message, true);
    return { ok: false, error: message };
  } finally {
    working = false;
    updateButtons();
  }
}

function renderPreview(table: TableInfo): void {
  const target = element<HTMLTableElement>("preview");
  target.replaceChildren();
  const selected = [...(choices.get(table.id) ?? [])].sort((a, b) => a - b);
  const shown = selected.slice(0, 50);
  const head = document.createElement("thead");
  const heading = document.createElement("tr");
  for (const index of shown) {
    const cell = document.createElement("th");
    cell.textContent = renameHeader(table.headers[index]!, headerReplacements.get(table.id)) || `Spalte ${index + 1}`;
    heading.append(cell);
  }
  head.append(heading);
  const body = document.createElement("tbody");
  for (const row of table.preview) {
    const tr = document.createElement("tr");
    for (const index of shown) {
      const td = document.createElement("td");
      const value = replacements.get(table.id)?.get(index) ?? row[index] ?? "";
      td.textContent = value.length > 500 ? `${value.slice(0, 500)} …` : value;
      tr.append(td);
    }
    body.append(tr);
  }
  target.append(head, body);
  element("counts").textContent = `${selected.length} / ${table.headers.length} Spalten`;
  element("preview").setAttribute("aria-label", "Vorschau: maximal 50 Spalten und 500 Zeichen je Zelle");
}

function renderColumns(): void {
  const table = currentTable();
  if (!table) return;
  const target = element("columns");
  target.replaceChildren();
  const selected = choices.get(table.id)!;
  const term = search.value.toLocaleLowerCase();
  for (const [index, header] of displayedHeaders(table).entries()) {
    if (!header.toLocaleLowerCase().includes(term)) continue;
    const label = document.createElement("label");
    label.className = "column";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = selected.has(index);
    checkbox.disabled = working;
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) selected.add(index);
      else selected.delete(index);
      invalidate();
      renderPreview(table);
      renderReplacementRules();
    });
    const text = document.createElement("span");
    text.textContent = `${index + 1}. ${header || "(ohne Überschrift)"}`;
    label.append(checkbox, text);
    target.append(label);
  }
  renderPreview(table);
}

function renderTable(): void {
  const table = currentTable();
  if (!table) return;
  element("csv-options").hidden = !table.csv;
  if (table.csv) {
    const options = overrides[table.id] ?? table.csv;
    encoding.value = options.encoding;
    delimiter.value = options.delimiter;
  }
  search.value = "";
  columnList.value = "";
  columnListResult.textContent = "";
  headerReplacementInput.value = headerReplacements.get(table.id) ?? "";
  headerReplacementDirty = false;
  renderReplacementOptions(table);
  loadReplacement();
  renderColumns();
}

function renderReplacementOptions(table: TableInfo, selectedColumn = ""): void {
  replacementColumn.replaceChildren();
  for (const [index, header] of displayedHeaders(table).entries()) {
    const option = document.createElement("option");
    option.value = String(index);
    option.textContent = `${index + 1}. ${header || "(ohne Überschrift)"}`;
    replacementColumn.append(option);
  }
  if (selectedColumn !== "") replacementColumn.value = selectedColumn;
}

function renderReplacementRules(): void {
  const table = currentTable();
  const list = element("replacement-rules");
  list.replaceChildren();
  if (!table) return;
  for (const [column, value] of replacements.get(table.id) ?? []) {
    const item = document.createElement("li");
    item.textContent = `${column + 1}. ${renameHeader(table.headers[column]!, headerReplacements.get(table.id)) || "(ohne Überschrift)"} → ${value === "" ? "(leerer Text)" : JSON.stringify(value)}${choices.get(table.id)?.has(column) ? "" : " — inaktiv: Spalte abgewählt"}`;
    list.append(item);
  }
}

function loadReplacement(): void {
  replacementDirty = false;
  const value = replacements.get(tableSelect.value)?.get(Number(replacementColumn.value));
  replacementValue.value = value ?? "";
  element("replacement-state").textContent = value === undefined
    ? "Keine Regel für diese Spalte aktiv. Text eingeben und anwenden."
    : "Aktiver Ersatzwert geladen. Regel entfernen stellt die Originalwerte wieder her.";
  renderReplacementRules();
  updateButtons();
}

function renderAnalysis(value: Analysis, keepChoices = false): void {
  analysis = value;
  replacements.clear();
  headerReplacements.clear();
  headerReplacementDirty = false;
  replacementDirty = false;
  csvDirty = false;
  invalidate();
  element("source-name").textContent = `${value.sourceName} · ${bytes(value.sourceBytes)} · ${value.tables.length} Tabelle(n) · ${value.mediaCount} weitere Datei(en)`;
  element("workspace").hidden = false;
  element("export-section").hidden = false;
  element("warnings").textContent = value.warnings.join("\n");
  element("warnings").hidden = !value.warnings.length;
  tableSelect.replaceChildren();
  for (const table of value.tables) {
    if (!keepChoices || !choices.has(table.id)) {
      choices.set(table.id, new Set(table.headers.map((_header, index) => index)));
    } else {
      choices.set(table.id, new Set([...choices.get(table.id)!].filter((column) => column < table.headers.length)));
    }
    if (table.csv) overrides[table.id] = { ...table.csv };
    const option = document.createElement("option");
    option.value = table.id;
    option.textContent = `${table.sourceName}${table.sheetName ? ` → ${table.sheetName}` : ""}${table.needsCsvConfirmation ? " ⚠ CSV-Einstellungen bestätigen" : ""}`;
    tableSelect.append(option);
  }
  renderTable();
  updateButtons();
}

openButton.addEventListener("click", async () => {
  const result = await perform("Quelldatei auswählen und analysieren …", () => window.cleaner.open());
  if (result.ok && result.value) {
    choices.clear();
    for (const key of Object.keys(overrides)) delete overrides[key];
    renderAnalysis(result.value);
    status(result.value.tables.some((table) => table.csvError)
      ? "CSV-Lesefehler. Bitte die angezeigten Einstellungen korrigieren; Export ist gesperrt."
      : "Analyse abgeschlossen. Wähle die Spalten aus, die erhalten bleiben sollen.");
  } else if (!result.ok) reset();
  else status("Dateiauswahl abgebrochen.");
});
tableSelect.addEventListener("change", renderTable);
search.addEventListener("input", renderColumns);
element("all").addEventListener("click", () => {
  const table = currentTable();
  if (!table) return;
  choices.set(table.id, new Set(table.headers.map((_value, index) => index)));
  invalidate(); renderColumns(); renderReplacementRules();
});
element("none").addEventListener("click", () => {
  const table = currentTable();
  if (!table) return;
  choices.set(table.id, new Set());
  invalidate(); renderColumns(); renderReplacementRules();
});

columnList.addEventListener("input", () => { columnListResult.textContent = ""; });
element("remove-columns").addEventListener("click", () => {
  const table = currentTable();
  if (!table) return;
  const result = matchColumnList(displayedHeaders(table), columnList.value);
  if (!result.requestedCount) {
    columnListResult.textContent = "Bitte mindestens einen Spaltennamen eingeben.";
    return;
  }
  const selected = choices.get(table.id)!;
  let removed = 0;
  for (const index of result.indices) {
    if (selected.delete(index)) removed++;
  }
  if (removed > 0) {
    invalidate();
    renderColumns();
    renderReplacementRules();
  }
  columnListResult.textContent = `${result.indices.length} passende Spalte(n), ${removed} neu abgewählt.${result.missing.length ? `\nNicht gefunden: ${result.missing.join(", ")}` : ""}`;
});

function renderHeaderChange(table: TableInfo): void {
  renderReplacementOptions(table, replacementColumn.value);
  renderColumns();
  renderReplacementRules();
  columnListResult.textContent = "";
  invalidate();
}

headerReplacementInput.addEventListener("input", () => {
  headerReplacementDirty = true;
  invalidate();
});
element("header-apply").addEventListener("click", () => {
  const table = currentTable();
  if (!table) return;
  const value = headerReplacementInput.value.trim();
  const error = headerReplacementError(value);
  if (error) {
    element("header-state").textContent = error;
    return;
  }
  headerReplacements.set(table.id, value);
  headerReplacementInput.value = value;
  headerReplacementDirty = false;
  renderHeaderChange(table);
});
element("header-reset").addEventListener("click", () => {
  const table = currentTable();
  if (!table) return;
  headerReplacements.delete(table.id);
  headerReplacementInput.value = "";
  headerReplacementDirty = false;
  renderHeaderChange(table);
});

replacementColumn.addEventListener("change", loadReplacement);
replacementValue.addEventListener("input", () => {
  replacementDirty = true;
  invalidate();
  element("replacement-state").textContent = "Noch nicht angewendet. Bitte Ersatzwert anwenden oder durch erneute Spaltenwahl verwerfen.";
});
applyReplacement.addEventListener("click", () => {
  const table = currentTable();
  if (!table || replacementColumn.value === "") return;
  const rules = replacements.get(table.id) ?? new Map<number, string>();
  rules.set(Number(replacementColumn.value), replacementValue.value);
  replacements.set(table.id, rules);
  invalidate();
  loadReplacement();
  renderPreview(table);
});
removeReplacement.addEventListener("click", () => {
  const table = currentTable();
  if (!table) return;
  replacements.get(table.id)?.delete(Number(replacementColumn.value));
  invalidate();
  loadReplacement();
  renderPreview(table);
});

function csvChanged(): void {
  const table = currentTable();
  if (!table?.csv) return;
  const allowed: CsvEncoding[] = ["utf8", "utf8-bom", "utf16le", "win1252"];
  const selectedEncoding = allowed.find((value) => value === encoding.value);
  if (!selectedEncoding) { status("Ungültige Zeichencodierung.", true); return; }
  overrides[table.id] = { encoding: selectedEncoding, delimiter: delimiter.value };
  csvDirty = true;
  invalidate();
  status("CSV-Einstellungen geändert. Bitte anwenden, um Vorschau und Spalten neu zu analysieren.");
}
encoding.addEventListener("change", csvChanged);
delimiter.addEventListener("change", csvChanged);
applyCsv.addEventListener("click", async () => {
  const result = await perform("CSV-Einstellungen prüfen …", () => window.cleaner.reanalyze(overrides));
  if (result.ok) {
    renderAnalysis(result.value);
    status(result.value.tables.some((table) => table.csvError)
      ? "CSV-Lesefehler besteht weiterhin. Bitte Einstellungen und Quelldatei prüfen."
      : "CSV-Einstellungen übernommen. Spaltenauswahl, Ersatzregeln und Umbenennungen wurden zurückgesetzt.");
  } else {
    csvDirty = true;
    invalidate();
  }
});

function renderReport(value: ReferenceReport): void {
  report = value;
  const target = element("report");
  target.replaceChildren();
  const summary = document.createElement("p");
  summary.textContent = `${value.keptFiles} Datei(en) behalten (${bytes(value.keptBytes)}) · ${value.removedFiles} Datei(en) entfernen`;
  target.append(summary);
  if (value.issueCount) {
    const heading = document.createElement("strong");
    heading.textContent = `${value.issueCount} Referenzproblem(e) oder beschädigte Medien. Fehlende und mehrdeutige Pfade: Anzeige auf je 1.000 begrenzt.`;
    const list = document.createElement("ul");
    for (const [kind, paths] of [["Fehlt", value.missing], ["Mehrdeutig", value.ambiguous]] as const) {
      for (const path of paths) {
        const item = document.createElement("li");
        item.textContent = `${kind}: ${path}`;
        list.append(item);
      }
      for (const damaged of value.damaged) {
        const item = document.createElement("li");
        item.textContent = `Beschädigt: ${damaged.name} — ${damaged.error}. Referenzen werden geleert; das Medium wird ausgelassen.`;
        list.append(item);
      }
    }
    target.append(heading, list);
  }
  target.hidden = false;
  acceptIssues.checked = false;
  element("issue-confirmation").hidden = !value.issueCount;
  updateButtons();
}

prepareButton.addEventListener("click", async () => {
  if (!analysis) return;
  invalidate();
  const selections: Selection[] = analysis.tables.map((table) => ({
    tableId: table.id, columns: [...choices.get(table.id)!], csv: table.csv,
    replacements: [...(replacements.get(table.id) ?? [])].map(([column, value]) => ({ column, value })),
    headerReplacement: headerReplacements.get(table.id),
  }));
  const result = await perform("Spalten filtern und Medienreferenzen prüfen …", () => window.cleaner.prepare(selections));
  if (result.ok) {
    renderReport(result.value);
    status(result.value.issueCount ? "Prüfung abgeschlossen. Bitte Referenzprobleme bestätigen." : "Prüfung abgeschlossen. Das ZIP kann gespeichert werden.");
  }
});
acceptIssues.addEventListener("change", updateButtons);
saveButton.addEventListener("click", async () => {
  const result = await perform("Neues ZIP erstellen …", () => window.cleaner.save());
  if (result.ok) status(result.value
    ? `ZIP gespeichert:\n${result.value}${report?.damaged.length ? `\n${report.damaged.length} beschädigte Medien ausgelassen; Details siehe Prüfbericht.` : ""}`
    : "Speichern abgebrochen.");
});
cancelButton.addEventListener("click", async () => {
  cancelButton.disabled = true;
  const result = await window.cleaner.cancel();
  if (!result.ok) status(result.error, true);
  cancelButton.disabled = false;
});

window.cleaner.onProgress((value) => {
  status(value.detail);
  if (value.total && value.completed !== undefined) {
    progress.max = value.total;
    progress.value = value.completed;
  } else progress.removeAttribute("value");
});
updateButtons();
