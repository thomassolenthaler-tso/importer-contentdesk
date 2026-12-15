export function matchColumnList(headers: readonly string[], input: string): {
  indices: number[];
  missing: string[];
  requestedCount: number;
} {
  const requested = new Set(input.split(/[,\r\n]+/).map((name) => name.trim()).filter(Boolean));
  const found = new Set<string>();
  const indices: number[] = [];
  headers.forEach((header, index) => {
    if (requested.has(header)) {
      found.add(header);
      indices.push(index);
    }
  });
  return {
    indices,
    missing: [...requested].filter((name) => !found.has(name)),
    requestedCount: requested.size,
  };
}
