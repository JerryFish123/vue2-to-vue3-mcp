/** Minimal unified-diff style output (line-based, no external deps). */
export function unifiedDiff(
  filePath: string,
  before: string,
  after: string,
): string {
  if (before === after) {
    return `--- a/${filePath}\n+++ b/${filePath}\n@@ no changes @@\n`;
  }
  const a = before.split(/\r?\n/);
  const b = after.split(/\r?\n/);
  const lines: string[] = [
    `--- a/${filePath}`,
    `+++ b/${filePath}`,
    `@@ -1,${a.length} +1,${b.length} @@`,
  ];
  const max = Math.max(a.length, b.length);
  for (let i = 0; i < max; i++) {
    const left = a[i];
    const right = b[i];
    if (left === right) {
      if (left !== undefined) lines.push(` ${left}`);
    } else {
      if (left !== undefined) lines.push(`-${left}`);
      if (right !== undefined) lines.push(`+${right}`);
    }
  }
  return lines.join("\n") + "\n";
}
