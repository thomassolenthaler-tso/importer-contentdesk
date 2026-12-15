export type CsvEncoding = "utf8" | "utf8-bom" | "utf16le" | "win1252";

export interface CsvOptions {
  encoding: CsvEncoding;
  delimiter: string;
}

export interface TableInfo {
  id: string;
  sourceName: string;
  sheetName?: string;
  headers: string[];
  preview: string[][];
  csv?: CsvOptions;
  csvError?: string;
  needsCsvConfirmation: boolean;
}

export interface Analysis {
  sourcePath: string;
  sourceName: string;
  sourceBytes: number;
  tables: TableInfo[];
  mediaCount: number;
  warnings: string[];
}

export interface ColumnReplacement {
  column: number;
  value: string;
}

export interface Selection {
  tableId: string;
  columns: number[];
  csv?: CsvOptions;
  replacements?: ColumnReplacement[];
  headerReplacement?: string;
}

export interface ReferenceReport {
  keptFiles: number;
  removedFiles: number;
  keptBytes: number;
  missing: string[];
  ambiguous: string[];
  damaged: { name: string; error: string }[];
  issueCount: number;
}

export interface Progress {
  phase: string;
  detail: string;
  completed?: number;
  total?: number;
}

export type WorkerRequest =
  | { kind: "analyze"; sourcePath: string; workspace: string; csvOverrides?: Record<string, CsvOptions> }
  | { kind: "prepare"; selections: Selection[]; workspace: string; sourcePath: string }
  | { kind: "export"; workspace: string; sourcePath: string; partialPath: string };

export type WorkerResult =
  | { kind: "analysis"; analysis: Analysis }
  | { kind: "prepared"; report: ReferenceReport }
  | { kind: "exported" };

export type WorkerMessage =
  | { kind: "progress"; progress: Progress }
  | { kind: "result"; result: WorkerResult }
  | { kind: "error"; message: string };

export type ActionResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string; cancelled?: boolean };

export interface DesktopApi {
  open(): Promise<ActionResult<Analysis | null>>;
  reanalyze(overrides: Record<string, CsvOptions>): Promise<ActionResult<Analysis>>;
  prepare(selections: Selection[]): Promise<ActionResult<ReferenceReport>>;
  save(): Promise<ActionResult<string | null>>;
  cancel(): Promise<ActionResult<void>>;
  onProgress(callback: (progress: Progress) => void): () => void;
}
