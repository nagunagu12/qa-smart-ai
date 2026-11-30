export function escapeCsvCell(value: string): string {
  const safeValue = /^[\t\r\n ]*[=+\-@]/.test(value) ? `'${value}` : value;
  return `"${safeValue.replace(/"/g, '""')}"`;
}

export function serializeCsv(
  headers: string[],
  rows: string[][],
  excludeSensitiveFields = false,
): string {
  const sensitiveColumn = (header: string) =>
    /evidence|transcript|tester|reviewer|reported by|assigned to|retest history/i.test(header);
  const safeRows = excludeSensitiveFields
    ? rows.map((row) => row.map((value, index) => (
      sensitiveColumn(headers[index] ?? '') ? '' : value
    )))
    : rows;
  return [headers, ...safeRows]
    .map((row) => row.map(escapeCsvCell).join(','))
    .join('\r\n');
}
