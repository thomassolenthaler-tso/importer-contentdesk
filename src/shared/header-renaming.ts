export function headerReplacementError(value: unknown): string | undefined {
  if (typeof value !== "string" || !value || value !== value.trim() ||
    value.startsWith("-") || /[\0\r\n]/.test(value)) {
    return "Bitte einen neuen Wert ohne führenden Bindestrich, äußere Leerzeichen oder Zeilenumbrüche eingeben.";
  }
  return undefined;
}

export function renameHeader(header: string, replacement?: string): string {
  return replacement === undefined
    ? header
    : header.replaceAll("-ecommerce", () => `-${replacement}`);
}

export function headerConflicts(
  headers: readonly string[],
  columns: Iterable<number>,
  replacement?: string,
): string[] {
  const originals = new Map<string, string>();
  const conflicts = new Set<string>();
  for (const column of columns) {
    const original = headers[column]!;
    const renamed = renameHeader(original, replacement);
    if (originals.has(renamed) && originals.get(renamed) !== original) conflicts.add(renamed);
    originals.set(renamed, original);
  }
  return [...conflicts];
}
